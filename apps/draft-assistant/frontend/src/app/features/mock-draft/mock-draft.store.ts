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
import { DraftPlayerRow, SleeperDraft } from "../../core/models";
import { gradeDraftReport } from "../draft/draft-report/grade-draft-report.util";
import { AppStore } from "../../core/state/app.store";
import { StorageService } from "../../core/services/storage.service";
import { PlayerNormalizationService } from "../../core/services/player-normalization.service";
import { ConsensusAggregatorService } from "../../core/services/consensus-aggregator.service";
import { NflverseService } from "../../core/adapters/nflverse/nflverse.service";
import { CfbdService, normalizeCfbdName } from "../../core/adapters/cfbd/cfbd.service";
import { nflSeason } from "../../core/utils/season.util";
import { toErrorMessage } from "../../core/utils/error.util";
import { receptionPoints } from "../draft/utils/draft-format.util";
import {
  countRecentPositionPicks,
  POSITION_RUN_WINDOW,
  runHazardFactors,
} from "../draft/utils/board-state.util";
import { generateExplanation } from "../draft/score-explanation.util";
import { prepareBoard, scoreBoard, sortByRanking } from "../draft/utils/draft-score.util";
import {
  buildRosterFillInfo,
  computeNeedMultipliers,
  computeSmartNeeds,
  recentNflRound,
} from "../draft/utils/wcs-pipeline.util";
import { MyRankingsRepository } from "../my-rankings/my-rankings.repository";
import { MyRankingContext } from "../my-rankings/my-rankings.util";
import {
  buildMarketPool,
  chooseCpuPick,
  countPositions,
  countSlots,
  createRng,
  defaultSettingsFromLeague,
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

export interface MockTeamGrade {
  name: string;
  isUser: boolean;
  /** Sum of the drafted values. */
  value: number;
  /** Null in a rookie draft. */
  lineupStrength: number | null;
  /** Value above what the pick numbers usually bring; rookie drafts only. */
  slotSurplus: number | null;
  grade: string;
  summary: string;
}

interface MockDraftState {
  phase: MockPhase;
  error: string | null;
  settings: MockDraftSettings;
  /** Resolved user slot for the running draft. */
  userSlot: number;
  seed: number;
  /** Every loaded player; the values are calculated over all of them. */
  allRows: DraftPlayerRow[];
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
    allRows: [],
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

  // Same ranking as the Draft page (REQ-MD-08, utils/draft-score.util.ts).
  withComputed(
    (
      store,
      aggregator = inject(ConsensusAggregatorService),
      nflverse = inject(NflverseService),
      cfbd = inject(CfbdService),
      myRankingsRepo = inject(MyRankingsRepository),
    ) => {
      const draftPicksMap = toSignal(nflverse.draftPicks$, { initialValue: new Map() });
      const cfbdMetricsByName = toSignal(cfbd.rookieMetricsByName$, { initialValue: new Map() });

      const myRanking = computed((): MyRankingContext | null => {
        const settings = store.settings();
        return myRankingsRepo.contextFor({
          mode: settings.mode,
          superflex: settings.format === "sf",
        });
      });

      /** Uses every row, not only the pool, so values match the Draft page. */
      const preparedBoard = computed(() =>
        prepareBoard(store.allRows(), store.settings().mode, {
          aggregator,
          myRanking: myRanking(),
        }),
      );
      const baseValueByPlayer = computed(() => preparedBoard().base);

      /** Ranking + explanation for available players; only evaluated on the user's turn. */
      const wcsBoard = computed((): Map<string, { wcs: number; explanation: string }> => {
        const out = new Map<string, { wcs: number; explanation: string }>();
        if (!store.isUserTurn()) return out;
        const rows = store.rows();
        const mode = store.settings().mode;
        const nextPick = store.userNextPickNumber();
        const currentPick = store.currentPickNo();
        const board = preparedBoard();

        const picks = store.picks().map((p) => ({
          roster_id: p.slot,
          player_id: p.playerId,
          pick_no: p.pickNo,
        }));
        const { configuredByPos, filledByPos } = buildRosterFillInfo(
          store.rosterTemplate(),
          picks,
          store.userSlot(),
          rows,
          [],
        );
        const rowById = store.rowById();
        const qbByTeam = new Map<string, string>();
        const byeCounts = new Map<number, number>();
        for (const p of store.picks()) {
          if (!p.isUser) continue;
          const r = rowById.get(p.playerId);
          if (r?.position === "QB" && r.team) qbByTeam.set(r.team, r.fullName);
          if (r?.byeWeek != null) byeCounts.set(r.byeWeek, (byeCounts.get(r.byeWeek) ?? 0) + 1);
        }
        const available = store.availableRows();
        // Same needs as in a real league, where every mock team starts with an empty roster.
        const smart = computeSmartNeeds({
          mode,
          rosterPositions: store.rosterTemplate(),
          leagueRosters: Array.from({ length: store.settings().teams }, (_, i) => ({
            rosterId: i + 1,
            playerIds: [],
          })),
          picks,
          userRosterId: store.userSlot(),
          existingRosterPlayerIds: [],
          rows,
          base: board.base,
        });
        const needMultipliers = computeNeedMultipliers(
          available,
          mode,
          configuredByPos,
          filledByPos,
          qbByTeam,
          byeCounts,
          smart.active ? new Map(smart.needs.map((n) => [n.position, n])) : null,
        );
        const positionById = new Map(rows.map((r) => [r.playerId, r.position as string]));
        const scores = scoreBoard({
          rows,
          board,
          pickedIds: store.pickedIds(),
          opponentPicks:
            nextPick === null
              ? null
              : Array.from({ length: nextPick - currentPick - 1 }, (_, i) => currentPick + 1 + i),
          needMultipliers,
          hazardFactors: runHazardFactors(picks, positionById),
          avoidIds: myRanking()?.avoidIds ?? null,
        });
        const ranked = sortByRanking(available, board.tiers, scores);
        const recent = countRecentPositionPicks(picks, positionById);
        const leftInTier = new Map<string, number>();
        const tierKey = (r: DraftPlayerRow) => `${r.position}:${board.tiers.get(r.playerId)}`;
        for (const r of ranked) leftInTier.set(tierKey(r), (leftInTier.get(tierKey(r)) ?? 0) + 1);

        // Insertion order is the ranking order.
        for (const row of ranked) {
          const base = board.base.get(row.playerId);
          const score = scores.get(row.playerId);
          if (!score || !base) continue;
          const college = cfbdMetricsByName().get(normalizeCfbdName(row.fullName));
          const explanation = generateExplanation({
            baseValue: base.baseValue,
            baseValueDivergence: base.divergence,
            pAvailAtNext: score.pAvailAtNext,
            waitingBonus: score.waitingBonus,
            valueIfWaiting: score.valueIfWaiting,
            tier: board.tiers.get(row.playerId) ?? null,
            lastInTier: leftInTier.get(tierKey(row)) === 1,
            expectedPick: board.expected.get(row.playerId)?.mean ?? null,
            currentPickNumber: currentPick,
            age: row.age,
            position: row.position,
            positionRunCount: recent[row.position] ?? 0,
            positionRunWindow: POSITION_RUN_WINDOW,
            needMultiplier: needMultipliers.get(row.playerId) ?? 1,
            draftMode: mode,
            nflRound: recentNflRound(row, draftPicksMap()),
            breakoutAge: college?.breakoutAge ?? null,
            ras: college?.ras ?? null,
            stackSynergyQbName:
              row.position !== "QB" && row.team ? (qbByTeam.get(row.team) ?? null) : null,
            injuryStatus: row.injuryStatus,
          });
          out.set(row.playerId, { wcs: score.score, explanation });
        }
        return out;
      });

      return { baseValueByPlayer, wcsBoard };
    },
  ),

  withComputed((store, appStore = inject(AppStore)) => ({
    /** Top picks in ranking order with explanations (REQ-MD-14). */
    recommendations: computed((): MockRecommendation[] => {
      const board = store.wcsBoard();
      const rowById = store.rowById();
      return [...board.entries()]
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
        const place = new Map([...board.keys()].map((id, i) => [id, i]));
        const placeOf = (r: MockListRow): number => place.get(r.row.playerId) ?? place.size;
        list.sort((a, b) => placeOf(a) - placeOf(b));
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
    /** Same grading as the Draft report (REQ-MD-19); best team first. */
    grades: computed((): MockTeamGrade[] => {
      const teams = store.teamRosters();
      const draft: SleeperDraft = {
        draft_id: "mock",
        league_id: "",
        settings: { teams: teams.length },
        slot_to_roster_id: Object.fromEntries(teams.map((t) => [t.slot, t.slot])),
      };
      const report = gradeDraftReport({
        draft,
        picks: store.picks().map((p) => ({
          player_id: p.playerId,
          roster_id: p.slot,
          round: p.round,
          pick_no: p.pickNo,
        })),
        rows: store.allRows(),
        valueByPlayer: new Map(
          [...store.baseValueByPlayer()].map(([id, v]) => [id, v.baseValue] as const),
        ),
        rosterDisplayNames: Object.fromEntries(teams.map((t) => [t.slot, t.name])),
        rosterPositions: store.rosterTemplate(),
        userRosterId: store.userSlot(),
        rookiePool: store.settings().mode === "rookie",
        leagueRosters: [],
      });
      return report.teams.map((t) => ({
        name: t.name,
        isUser: t.isUser,
        value: t.picks.reduce((sum, p) => sum + p.value, 0),
        lineupStrength: "lineupStrength" in t ? t.lineupStrength : null,
        slotSurplus: "slotSurplus" in t ? t.slotSurplus : null,
        grade: t.grade,
        summary: t.summary,
      }));
    }),
  })),

  withMethods(
    (
      store,
      appStore = inject(AppStore),
      storage = inject(StorageService),
      playerNorm = inject(PlayerNormalizationService),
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
          store
            .rows()
            .map((r, i) => ({ playerId: r.playerId, position: r.position, marketRank: i + 1 }))
            .filter((r) => !store.pickedIds().has(r.playerId)),
          {
            pickNo,
            counts,
            slots: store.rosterSlots(),
            format,
            picksLeftIncludingThis: Math.max(1, rounds - teamPicks.length),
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
        const isSuperflex = settings.format === "sf";
        const rec = receptionPoints(null, appStore.selectedLeague());
        const key = `${isSuperflex}|${settings.mode}|${rec}`;
        let rows = rowsCache.get(key);
        if (!rows) {
          const season = Number(appStore.selectedLeague()?.season ?? nflSeason());
          rows = await playerNorm.buildPlayerRows({
            format: { isSuperflex, mode: settings.mode, receptionPoints: rec },
            season,
          });
          rowsCache.set(key, rows);
        }
        return rows;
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
            const allRows = await loadRows(settings);
            const rows = buildMarketPool(allRows, settings.mode);
            if (rows.length === 0) throw new Error("No players with rankings available.");
            const userSlot =
              settings.userSlot ??
              1 + Math.floor(createRng(mixSeed(resolvedSeed, -1))() * settings.teams);
            patchState(store, {
              allRows,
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
