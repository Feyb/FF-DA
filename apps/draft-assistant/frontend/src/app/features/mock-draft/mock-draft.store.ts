import { computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from "@ngrx/signals";
import { DraftPlayerRow } from "../../core/models";
import { AppStore } from "../../core/state/app.store";
import { StorageService } from "../../core/services/storage.service";
import { PlayerNormalizationService } from "../../core/services/player-normalization.service";
import { ConsensusAggregatorService } from "../../core/services/consensus-aggregator.service";
import { SurvivalService } from "../../core/services/survival.service";
import { NflverseService } from "../../core/adapters/nflverse/nflverse.service";
import { CfbdService } from "../../core/adapters/cfbd/cfbd.service";
import { nflSeason } from "../../core/utils/season.util";
import { toErrorMessage } from "../../core/utils/error.util";
import { SOURCE_WEIGHTS } from "../draft/config/mode-weights";
import { buildRookieScoreMap } from "../draft/utils/rookie-score.util";
import { buildEffScoreInputs, computeEffScores } from "../draft/utils/efficiency-score.util";
import { buildContextModMap } from "../draft/utils/context-mod.util";
import { buildSchemeFitMap } from "../draft/utils/scheme-fit.util";
import { computeVnp, VnpPlayer } from "../draft/utils/vnp.util";
import {
  computeRunHeat,
  countRecentPositionPicks,
  POSITION_RUN_WINDOW,
} from "../draft/utils/board-state.util";
import { generateExplanation } from "../draft/score-explanation.util";
import {
  buildConsensusInputs,
  buildContextModInputs,
  buildRookieScoreInputs,
  buildRosterFillInfo,
  buildSchemeFitInputs,
  buildTierCliffInfo,
  combineWcs,
  computeNeedMultipliers,
} from "../draft/utils/wcs-pipeline.util";
import {
  buildMarketPool,
  chooseCpuPick,
  countPositions,
  countSlots,
  createRng,
  defaultSettingsFromLeague,
  gradeTeams,
  isSnakeMode,
  mixSeed,
  MockDraftSettings,
  MockPick,
  MockPosition,
  nextPickForSlot,
  normalizeSettings,
  roundForPick,
  slotForPick,
  SPEED_DELAY_MS,
  starterTemplate,
  TeamGrade,
  undoLastUserPick,
} from "./mock-draft-engine.util";

export const MOCK_SETTINGS_STORAGE_KEY = "draftAssistant.mockDraft.settings";
const MAX_LIST_ROWS = 150;
const RECOMMENDATION_COUNT = 5;

export type MockPhase = "setup" | "loading" | "drafting" | "complete";
export type MockPositionFilter = MockPosition | "ALL";

export interface MockRecommendation {
  row: DraftPlayerRow;
  wcs: number;
  explanation: string;
}

export interface MockListRow {
  row: DraftPlayerRow;
  wcs: number | null;
}

export interface MockTeamRoster {
  slot: number;
  name: string;
  isUser: boolean;
  players: { pick: MockPick; row: DraftPlayerRow | null }[];
}

interface MockDraftState {
  phase: MockPhase;
  error: string | null;
  settings: MockDraftSettings;
  /** Resolved user slot for the running draft. */
  userSlot: number;
  seed: number;
  /** Market-ordered player pool for the running draft. */
  rows: DraftPlayerRow[];
  picks: MockPick[];
  searchQuery: string;
  positionFilter: MockPositionFilter;
}

export const MockDraftStore = signalStore(
  withState<MockDraftState>({
    phase: "setup",
    error: null,
    settings: defaultSettingsFromLeague(null),
    userSlot: 1,
    seed: 1,
    rows: [],
    picks: [],
    searchQuery: "",
    positionFilter: "ALL",
  }),
  withComputed((store, appStore = inject(AppStore)) => {
    const snake = computed(() => isSnakeMode(store.settings().mode));
    const totalPicks = computed(() => store.settings().teams * store.settings().rounds);
    const currentPickNo = computed(() => store.picks().length + 1);
    const pickedIds = computed(() => new Set(store.picks().map((p) => p.playerId)));
    const rowById = computed(() => new Map(store.rows().map((r) => [r.playerId, r])));
    const availableRows = computed(() => store.rows().filter((r) => !pickedIds().has(r.playerId)));
    const onClockSlot = computed(() =>
      slotForPick(currentPickNo(), store.settings().teams, snake()),
    );
    const isUserTurn = computed(
      () =>
        store.phase() === "drafting" &&
        currentPickNo() <= totalPicks() &&
        onClockSlot() === store.userSlot(),
    );
    const rosterTemplate = computed(() =>
      starterTemplate(store.settings().format, appStore.selectedLeague()?.roster_positions),
    );
    return {
      snake,
      totalPicks,
      currentPickNo,
      currentRound: computed(() => roundForPick(currentPickNo(), store.settings().teams)),
      pickedIds,
      rowById,
      availableRows,
      onClockSlot,
      isUserTurn,
      rosterTemplate,
      rosterSlots: computed(() => countSlots(rosterTemplate())),
      /** User's next pick after the current board state; when on the clock, the following one. */
      userNextPickNumber: computed((): number | null => {
        const { teams } = store.settings();
        const from = isUserTurn() ? currentPickNo() + 1 : currentPickNo();
        return nextPickForSlot(from, store.userSlot(), teams, snake(), totalPicks());
      }),
    };
  }),

  // WCS pipeline — same building blocks as DraftStore (REQ-MD-08).
  withComputed(
    (
      store,
      aggregator = inject(ConsensusAggregatorService),
      survival = inject(SurvivalService),
      nflverse = inject(NflverseService),
      cfbd = inject(CfbdService),
    ) => {
      const playerStatsMap = toSignal(nflverse.playerStats$, { initialValue: new Map() });
      const pfrStatsMap = toSignal(nflverse.pfrAdvStats$, { initialValue: new Map() });
      const ngsStatsMap = toSignal(nflverse.ngsStats$, { initialValue: new Map() });
      const ffOppMap = toSignal(nflverse.ffOpportunity$, { initialValue: new Map() });
      const draftPicksMap = toSignal(nflverse.draftPicks$, { initialValue: new Map() });
      const cfbdMetricsByName = toSignal(cfbd.rookieMetricsByName$, { initialValue: new Map() });

      const baseValueByPlayer = computed(() => {
        const consensus = aggregator.aggregate(buildConsensusInputs(store.rows()), {
          weights: SOURCE_WEIGHTS[store.settings().mode],
        });
        const out = new Map<string, { baseValue: number | null; divergence: number | null }>();
        for (const [pid, c] of consensus) {
          out.set(pid, { baseValue: c.baseValue, divergence: c.divergence });
        }
        return out;
      });

      // Static per-draft context (does not change per pick).
      const effScoreByPlayer = computed(() => {
        const rows = store.rows();
        if (rows.length === 0) return new Map<string, number | null>();
        return computeEffScores(
          buildEffScoreInputs(
            rows.map((r) => r.playerId),
            new Map(rows.map((r) => [r.playerId, r.position])),
            playerStatsMap(),
            pfrStatsMap(),
            ngsStatsMap(),
            ffOppMap(),
          ),
        );
      });
      const contextModByPlayer = computed(() => {
        const rows = store.rows();
        const schemeMap = buildSchemeFitMap(buildSchemeFitInputs(rows));
        const rookieMap = buildRookieScoreMap(
          buildRookieScoreInputs(rows, draftPicksMap(), cfbdMetricsByName()),
        );
        return buildContextModMap(
          buildContextModInputs(rows, effScoreByPlayer(), schemeMap, rookieMap, draftPicksMap()),
          store.settings().mode,
        );
      });

      /** WCS + explanation for available players; only evaluated on the user's turn. */
      const wcsBoard = computed((): Map<string, { wcs: number; explanation: string }> => {
        const out = new Map<string, { wcs: number; explanation: string }>();
        if (!store.isUserTurn()) return out;
        const rows = store.rows();
        const mode = store.settings().mode;
        const userSlot = store.userSlot();
        const picks = store.picks();
        const nextPick = store.userNextPickNumber();
        const baseMap = baseValueByPlayer();
        const ctxMap = contextModByPlayer();

        const pAvailMap = new Map<string, number>();
        if (nextPick !== null) {
          for (const r of rows) {
            if (r.adpMean === null) continue;
            const std = r.adpStd ?? survival.estimateSigma(r.adpMean);
            pAvailMap.set(r.playerId, survival.pAvailableAt(nextPick, r.adpMean, std));
          }
        }
        const cliffMap = buildTierCliffInfo(rows, baseMap, pAvailMap);

        const sleeperPicks = picks.map((p) => ({
          roster_id: p.slot,
          player_id: p.playerId,
          pick_no: p.pickNo,
        }));
        const { configuredByPos, filledByPos } = buildRosterFillInfo(
          store.rosterTemplate(),
          sleeperPicks,
          userSlot,
          rows,
          [],
        );
        const rowById = store.rowById();
        const qbByTeam = new Map<string, string>();
        const byeCounts = new Map<number, number>();
        for (const p of picks) {
          if (!p.isUser) continue;
          const r = rowById.get(p.playerId);
          if (r?.position === "QB" && r.team) qbByTeam.set(r.team, r.fullName);
          if (r?.byeWeek != null) byeCounts.set(r.byeWeek, (byeCounts.get(r.byeWeek) ?? 0) + 1);
        }
        const available = store.availableRows();
        const needMap = computeNeedMultipliers(
          available,
          mode,
          configuredByPos,
          filledByPos,
          qbByTeam,
          byeCounts,
        );
        const posById = new Map(rows.map((r) => [r.playerId, r.position as string]));
        const runMap = computeRunHeat(
          sleeperPicks,
          posById,
          available.map((r) => r.playerId),
        );
        const recent = countRecentPositionPicks(sleeperPicks, posById);
        const vnpMap =
          nextPick === null
            ? new Map<string, number>()
            : computeVnp(
                available.map(
                  (r): VnpPlayer => ({
                    playerId: r.playerId,
                    position: r.position,
                    projection: baseMap.get(r.playerId)?.baseValue ?? null,
                    adpMean: r.adpMean,
                    adpStd: r.adpStd,
                  }),
                ),
                nextPick,
                (n, m, s) => survival.pAvailableAt(n, m, s),
              );
        const effMap = effScoreByPlayer();
        const currentPickNumber = store.currentPickNo();

        for (const row of available) {
          const base = baseMap.get(row.playerId);
          if (!base || base.baseValue === null) continue;
          const tierInfo = cliffMap.get(row.playerId);
          const needMult = needMap.get(row.playerId) ?? 1.0;
          const vnp = vnpMap.get(row.playerId) ?? 0;
          const wcs = combineWcs(
            {
              baseValue: base.baseValue,
              cliffRaw: tierInfo?.cliff ?? 0,
              pAvail: pAvailMap.get(row.playerId),
              runHeat: runMap.get(row.playerId) ?? 0,
              vnp,
              needMult,
              contextMod: ctxMap.get(row.playerId) ?? 1.0,
            },
            mode,
          );
          const explanation = generateExplanation({
            baseValue: base.baseValue,
            baseValueDivergence: base.divergence,
            pAvailAtNext: pAvailMap.get(row.playerId) ?? null,
            tierCliffScore: tierInfo?.cliff ?? null,
            nextTierMeanBaseValue: tierInfo?.nextMean ?? null,
            thisTierMeanBaseValue: tierInfo?.thisMean ?? null,
            tier: tierInfo?.tier ?? null,
            adpDelta: row.adpDelta,
            adpMean: row.adpMean,
            currentPickNumber,
            age: row.age,
            position: row.position,
            positionRunCount: recent[row.position] ?? 0,
            positionRunWindow: POSITION_RUN_WINDOW,
            needMultiplier: needMult,
            draftMode: mode,
            nflRound: draftPicksMap().get(row.playerId)?.round ?? null,
            effScore: effMap.get(row.playerId) ?? null,
            vnp,
            stackSynergyQbName:
              row.position !== "QB" && row.team ? (qbByTeam.get(row.team) ?? null) : null,
            injuryStatus: row.injuryStatus,
          });
          out.set(row.playerId, { wcs, explanation });
        }
        return out;
      });

      return { baseValueByPlayer, wcsBoard };
    },
  ),

  withComputed((store, appStore = inject(AppStore)) => ({
    /** Top WCS picks with explanations (REQ-MD-14). */
    recommendations: computed((): MockRecommendation[] => {
      const board = store.wcsBoard();
      const rowById = store.rowById();
      return [...board.entries()]
        .sort((a, b) => b[1].wcs - a[1].wcs)
        .slice(0, RECOMMENDATION_COUNT)
        .map(([pid, v]) => ({ row: rowById.get(pid)!, wcs: v.wcs, explanation: v.explanation }))
        .filter((r) => !!r.row);
    }),

    /** Searchable list of available players (REQ-MD-14). */
    playerList: computed((): MockListRow[] => {
      const q = store.searchQuery().toLowerCase().trim();
      const pos = store.positionFilter();
      const board = store.wcsBoard();
      const list = store
        .availableRows()
        .filter((r) => pos === "ALL" || r.position === pos)
        .filter((r) => !q || r.fullName.toLowerCase().includes(q))
        .map((row) => ({ row, wcs: board.get(row.playerId)?.wcs ?? null }));
      if (board.size > 0) {
        list.sort((a, b) => (b.wcs ?? -Infinity) - (a.wcs ?? -Infinity));
      }
      return list.slice(0, MAX_LIST_ROWS);
    }),

    teamRosters: computed((): MockTeamRoster[] => {
      const { teams } = store.settings();
      const rowById = store.rowById();
      const leagueName = appStore.selectedLeague() ? "Team" : "CPU";
      const out: MockTeamRoster[] = Array.from({ length: teams }, (_, i) => ({
        slot: i + 1,
        name: i + 1 === store.userSlot() ? "You" : `${leagueName} ${i + 1}`,
        isUser: i + 1 === store.userSlot(),
        players: [],
      }));
      for (const pick of store.picks()) {
        out[pick.slot - 1]?.players.push({ pick, row: rowById.get(pick.playerId) ?? null });
      }
      return out;
    }),

    /** Board grid: rounds × slots; null where the pick has not been made (REQ-MD-17). */
    boardGrid: computed((): (MockPick | null)[][] => {
      const { teams, rounds } = store.settings();
      const grid: (MockPick | null)[][] = Array.from({ length: rounds }, () =>
        Array.from<MockPick | null>({ length: teams }).fill(null),
      );
      for (const p of store.picks()) {
        const row = grid[p.round - 1];
        if (row) row[p.slot - 1] = p;
      }
      return grid;
    }),
  })),

  withComputed((store) => ({
    userRosterByPosition: computed((): { position: MockPosition; rows: DraftPlayerRow[] }[] => {
      const mine = store.teamRosters().find((t) => t.isUser);
      return (["QB", "RB", "WR", "TE"] as MockPosition[]).map((position) => ({
        position,
        rows: (mine?.players ?? [])
          .map((p) => p.row)
          .filter((r): r is DraftPlayerRow => r !== null && r.position === position),
      }));
    }),

    /** Per-team grade: drafted BaseValue sum vs league average (REQ-MD-19). */
    grades: computed((): TeamGrade[] => {
      const baseMap = store.baseValueByPlayer();
      return gradeTeams(
        store
          .teamRosters()
          .map((t) =>
            t.players.reduce((sum, p) => sum + (baseMap.get(p.pick.playerId)?.baseValue ?? 0), 0),
          ),
      );
    }),
  })),

  withMethods(
    (
      store,
      appStore = inject(AppStore),
      storage = inject(StorageService),
      playerNorm = inject(PlayerNormalizationService),
      survival = inject(SurvivalService),
    ) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const rowsCache = new Map<string, DraftPlayerRow[]>();

      const cancelTimer = (): void => {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
      };

      const isComplete = (): boolean =>
        store.picks().length >= store.totalPicks() || store.availableRows().length === 0;

      /** Make one CPU pick for the slot on the clock. Returns false if none possible. */
      const makeCpuPick = (): boolean => {
        const pickNo = store.currentPickNo();
        const slot = store.onClockSlot();
        const { format, rounds } = store.settings();
        const rowById = store.rowById();
        const teamPicks = store.picks().filter((p) => p.slot === slot);
        const counts = countPositions(
          teamPicks.map((p) => rowById.get(p.playerId)?.position ?? ""),
        );
        const playerId = chooseCpuPick(
          store.availableRows(),
          {
            pickNo,
            counts,
            slots: store.rosterSlots(),
            format,
            picksLeftIncludingThis: Math.max(1, rounds - teamPicks.length),
            sigmaFn: (m) => survival.estimateSigma(m),
          },
          createRng(mixSeed(store.seed(), pickNo)),
        );
        if (playerId === null) return false;
        patchState(store, {
          picks: [
            ...store.picks(),
            {
              pickNo,
              round: roundForPick(pickNo, store.settings().teams),
              slot,
              playerId,
              isUser: false,
            },
          ],
        });
        return true;
      };

      /** Advance CPU picks until the user's turn or the end (REQ-MD-15). */
      const runCpu = (): void => {
        cancelTimer();
        const delay = SPEED_DELAY_MS[store.settings().speed];
        const step = (): boolean => {
          if (store.phase() !== "drafting") return false;
          if (isComplete()) {
            patchState(store, { phase: "complete" });
            return false;
          }
          if (store.isUserTurn()) return false;
          if (!makeCpuPick()) {
            patchState(store, { phase: "complete" });
            return false;
          }
          return true;
        };
        if (delay === 0) {
          while (step()) {
            // keep picking synchronously
          }
          return;
        }
        const tick = (): void => {
          timer = null;
          if (step()) timer = setTimeout(tick, delay);
        };
        // First check synchronously so completion/user-turn is immediate.
        if (store.phase() !== "drafting") return;
        if (isComplete()) {
          patchState(store, { phase: "complete" });
          return;
        }
        if (!store.isUserTurn()) timer = setTimeout(tick, delay);
      };

      const loadRows = async (settings: MockDraftSettings): Promise<DraftPlayerRow[]> => {
        const isRookie = settings.mode === "rookie";
        const isSuperflex = settings.format === "sf";
        const key = `${isSuperflex}|${isRookie}`;
        let rows = rowsCache.get(key);
        if (!rows) {
          const season = Number(appStore.selectedLeague()?.season ?? nflSeason());
          rows = await playerNorm.buildPlayerRows({ format: { isSuperflex, isRookie }, season });
          rowsCache.set(key, rows);
        }
        return buildMarketPool(rows, settings.mode);
      };

      return {
        loadSettings(): void {
          const defaults = defaultSettingsFromLeague(appStore.selectedLeague());
          const saved = storage.getItem<Partial<MockDraftSettings>>(MOCK_SETTINGS_STORAGE_KEY);
          patchState(store, { settings: normalizeSettings(saved, defaults) });
        },
        updateSettings(partial: Partial<MockDraftSettings>): void {
          const settings = normalizeSettings({ ...store.settings(), ...partial }, store.settings());
          patchState(store, { settings });
          storage.setItem(MOCK_SETTINGS_STORAGE_KEY, settings);
        },
        /** Start a new mock draft (REQ-MD-02). `seed` makes CPU picks reproducible. */
        async start(seed?: number): Promise<void> {
          cancelTimer();
          const settings = store.settings();
          const resolvedSeed = (seed ?? Date.now()) >>> 0;
          patchState(store, { phase: "loading", error: null, picks: [], searchQuery: "" });
          try {
            const rows = await loadRows(settings);
            if (rows.length === 0) throw new Error("No players with rankings available.");
            const userSlot =
              settings.userSlot ??
              1 + Math.floor(createRng(mixSeed(resolvedSeed, -1))() * settings.teams);
            patchState(store, {
              rows,
              userSlot,
              seed: resolvedSeed,
              picks: [],
              phase: "drafting",
            });
            runCpu();
          } catch (error: unknown) {
            patchState(store, {
              phase: "setup",
              error: toErrorMessage(error, "Failed to load player data."),
            });
          }
        },
        /** User drafts a player on their turn (REQ-MD-14). */
        draftPlayer(playerId: string): void {
          if (!store.isUserTurn() || store.pickedIds().has(playerId)) return;
          if (!store.rowById().has(playerId)) return;
          const pickNo = store.currentPickNo();
          patchState(store, {
            picks: [
              ...store.picks(),
              {
                pickNo,
                round: roundForPick(pickNo, store.settings().teams),
                slot: store.userSlot(),
                playerId,
                isUser: true,
              },
            ],
            searchQuery: "",
          });
          runCpu();
        },
        /** Undo the user's last pick and all CPU picks after it (REQ-MD-16). */
        undo(): void {
          if (!store.picks().some((p) => p.isUser)) return;
          cancelTimer();
          patchState(store, { picks: undoLastUserPick(store.picks()), phase: "drafting" });
          runCpu();
        },
        /** Back to setup (REQ-MD-18). */
        restart(): void {
          cancelTimer();
          patchState(store, { phase: "setup", picks: [], error: null, searchQuery: "" });
        },
        setSearchQuery(searchQuery: string): void {
          patchState(store, { searchQuery });
        },
        setPositionFilter(positionFilter: MockPositionFilter): void {
          patchState(store, { positionFilter });
        },
        stop(): void {
          cancelTimer();
        },
      };
    },
  ),
  withHooks((store) => ({
    onInit(): void {
      store.loadSettings();
    },
    onDestroy(): void {
      store.stop();
    },
  })),
);
