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
import { rxMethod } from "@ngrx/signals/rxjs-interop";
import { catchError, EMPTY, firstValueFrom, forkJoin, map, pipe, switchMap, tap } from "rxjs";
import type { DraftPlayerRow, League, SleeperDraft } from "../../core/models";
import { FantasyCalcService } from "../../core/adapters/fantasycalc/fantasycalc.service";
import { SleeperService } from "../../core/adapters/sleeper/sleeper.service";
import { DraftHistoryStore } from "../../core/services/draft-history/draft-history.store";
import { toMapById } from "../../core/utils/array-mapping.util";
import { managerHabits, type ManagerHabits } from "../draft/utils/draft-habits.util";
import { roundForPick } from "../draft/utils/pick-order.util";
import { predictionPlayers, type UpcomingPick } from "../draft/utils/likely-picks.util";
import { type PredictionInput, predictPicks } from "../draft/utils/pick-prediction.util";
import { countByPosition, countSlots } from "../draft/utils/starter-needs.util";
import { gradeDraftReport } from "../draft/draft-report/grade-draft-report.util";
import { AppStore, onLeagueChange } from "../../core/state/app.store";
import { StorageService } from "../../core/services/storage.service";
import { PlayerNormalizationService } from "../../core/services/player-normalization.service";
import { ConsensusAggregatorService } from "../../core/services/consensus-aggregator.service";
import { NflverseService } from "../../core/adapters/nflverse/nflverse.service";
import { CfbdService } from "../../core/adapters/cfbd/cfbd.service";
import { rookieClass } from "../../core/utils/season.util";
import { toErrorMessage } from "../../core/utils/error.util";
import { receptionPoints } from "../draft/utils/draft-format.util";
import { boardSignals } from "../draft/utils/board-signals.util";
import { runHazardFactors } from "../draft/utils/board-state.util";
import { generateExplanation } from "../draft/score-explanation.util";
import { prepareBoard, scoreBoard, sortByRanking } from "../draft/utils/draft-score.util";
import {
  buildRosterFillInfo,
  computeNeedMultipliers,
  computeSmartNeeds,
  countByeWeeks,
  qbNameByTeam,
} from "../draft/utils/wcs-pipeline.util";
import { MyRankingsRepository } from "../my-rankings/my-rankings.repository";
import { MyRankingContext } from "../my-rankings/my-rankings.util";
import {
  buildMarketPool,
  canIncludeProspects,
  defaultRookieClass,
  defaultSettingsFromLeague,
  isSnakeMode,
  mixSeed,
  MockDraftSettings,
  MockPick,
  MockPosition,
  nextPickForSlot,
  normalizeSettings,
  roundsForMock,
  slotForPick,
  SPEED_DELAY_MS,
  starterTemplate,
  undoLastUserPick,
} from "./mock-draft-engine.util";
import { applySafetyRule, drawPlayer } from "./mock-opponent.util";
import { placeProspects } from "./prospect-place.util";
import { sortLeaguesForSwitcher } from "../../shared/components/app-nav/league-switcher.util";
import { createRng } from "../../core/utils/random.util";

export const MOCK_SETTINGS_STORAGE_KEY = "draftAssistant.mockDraft.settings";
const MAX_LIST_ROWS = 150;
const RECOMMENDATION_COUNT = 5;

export type MockPhase = "setup" | "loading" | "drafting" | "complete";
export type MockPositionFilter = MockPosition | "ALL";

export interface MockRecommendation {
  row: DraftPlayerRow;
  adp: number | null;
  wcs: number;
  explanation: string;
}

export interface MockListRow {
  row: DraftPlayerRow;
  adp: number | null;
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
  value: number;
  lineupStrength: number | null;
  slotSurplus: number | null;
  grade: string;
  summary: string;
}

interface LeagueMate {
  managerId: string;
  name: string;
}

interface MockDraftState {
  phase: MockPhase;
  error: string | null;
  /** The league that the mock takes its settings from. The app can have another one selected. */
  league: League | null;
  /** The leagues of the user, or only the selected one while they are not loaded. */
  leagues: League[];
  leaguesFailed: boolean;
  settings: MockDraftSettings;
  userSlot: number;
  seed: number;
  allRows: DraftPlayerRow[];
  rows: DraftPlayerRow[];
  picks: MockPick[];
  searchQuery: string;
  positionFilter: MockPositionFilter;
  /** The managers of the selected league without the user, in the order of their rosters. */
  leagueMates: LeagueMate[];
  leagueMatesFailed: boolean;
}

export const MockDraftStore = signalStore(
  withState<MockDraftState>({
    phase: "setup",
    error: null,
    league: null,
    leagues: [],
    leaguesFailed: false,
    settings: defaultSettingsFromLeague(null),
    userSlot: 1,
    seed: 1,
    allRows: [],
    rows: [],
    picks: [],
    searchQuery: "",
    positionFilter: "ALL",
    leagueMates: [],
    leagueMatesFailed: false,
  }),
  withComputed((store) => {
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
      starterTemplate(store.settings().format, store.league()?.roster_positions),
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
      /** A rookie mock has no rosters that the starting spots could be compared with. */
      hasNeeds: computed(() => store.settings().mode !== "rookie"),
      userNextPickNumber: computed((): number | null => {
        const { teams } = store.settings();
        const from = isUserTurn() ? currentPickNo() + 1 : currentPickNo();
        return nextPickForSlot(from, store.userSlot(), teams, snake(), totalPicks());
      }),
    };
  }),

  withComputed((store, history = inject(DraftHistoryStore)) => {
    const mateBySlot = computed((): Map<number, LeagueMate> => {
      const { teams, likeLeagueMates } = store.settings();
      if (!likeLeagueMates) return new Map();
      const opponentSlots = Array.from({ length: teams }, (_, i) => i + 1).filter(
        (slot) => slot !== store.userSlot(),
      );
      return new Map(
        store
          .leagueMates()
          .slice(0, opponentSlots.length)
          .map((mate, i) => [opponentSlots[i], mate]),
      );
    });
    return {
      leagueMatesAvailable: computed(() => store.league() !== null),
      mateBySlot,
      habitsBySlot: computed((): Map<number, ManagerHabits> => {
        const { mode, format } = store.settings();
        const current = {
          mode,
          superflex: format === "sf",
          ownLeagueIds: history.ownLeagueIds(),
          now: Date.now(),
        };
        const drafts = history.draftsByManager();
        return new Map(
          [...mateBySlot()].flatMap(([slot, { managerId }]) => {
            const habits = managerHabits(managerId, drafts.get(managerId) ?? [], current);
            return habits ? [[slot, habits] as const] : [];
          }),
        );
      }),
    };
  }),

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
      const preparedBoard = computed(() => {
        const { mode, format } = store.settings();
        return prepareBoard(
          store.allRows(),
          { mode, superflex: format === "sf" },
          { aggregator, myRanking: myRanking() },
        );
      });
      const baseValueByPlayer = computed(() => preparedBoard().base);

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
        const mine = store
          .picks()
          .filter((p) => p.isUser)
          .flatMap((p) => store.rowById().get(p.playerId) ?? []);
        const qbByTeam = qbNameByTeam(mine);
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
        const needMultipliers = store.hasNeeds()
          ? computeNeedMultipliers(
              available,
              mode,
              configuredByPos,
              filledByPos,
              qbByTeam,
              countByeWeeks(mine),
              smart.active ? new Map(smart.needs.map((n) => [n.position, n])) : null,
            )
          : new Map<string, number>();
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
        const signals = boardSignals({
          rows: ranked,
          ranked,
          board,
          scores,
          needMultipliers,
          picks,
          currentPickNumber: currentPick,
          mode,
          qbByTeam,
          cfbdByName: cfbdMetricsByName(),
          nflDraftPicks: draftPicksMap(),
        });
        // Insertion order is the ranking order.
        for (const [playerId, signal] of signals) {
          out.set(playerId, {
            wcs: scores.get(playerId)!.score,
            explanation: generateExplanation(signal),
          });
        }
        return out;
      });

      return {
        preparedBoard,
        baseValueByPlayer,
        adpByPlayer: computed(() => preparedBoard().adp),
        wcsBoard,
      };
    },
  ),

  withComputed((store) => ({
    recommendations: computed((): MockRecommendation[] => {
      const board = store.wcsBoard();
      const rowById = store.rowById();
      return [...board.entries()]
        .slice(0, RECOMMENDATION_COUNT)
        .map(([pid, v]) => ({
          row: rowById.get(pid)!,
          adp: store.adpByPlayer().get(pid) ?? null,
          wcs: v.wcs,
          explanation: v.explanation,
        }))
        .filter((r) => !!r.row);
    }),

    playerList: computed((): MockListRow[] => {
      const q = store.searchQuery().toLowerCase().trim();
      const pos = store.positionFilter();
      const board = store.wcsBoard();
      const list = store
        .availableRows()
        .filter((r) => pos === "ALL" || r.position === pos)
        .filter((r) => !q || r.fullName.toLowerCase().includes(q))
        .map((row) => ({
          row,
          adp: store.adpByPlayer().get(row.playerId) ?? null,
          wcs: board.get(row.playerId)?.wcs ?? null,
        }));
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
      const leagueName = store.league() ? "Team" : "CPU";
      const out: MockTeamRoster[] = Array.from({ length: teams }, (_, i) => ({
        slot: i + 1,
        name:
          i + 1 === store.userSlot()
            ? "You"
            : (store.mateBySlot().get(i + 1)?.name ?? `${leagueName} ${i + 1}`),
        isUser: i + 1 === store.userSlot(),
        players: [],
      }));
      for (const pick of store.picks()) {
        out[pick.slot - 1]?.players.push({ pick, row: rowById.get(pick.playerId) ?? null });
      }
      return out;
    }),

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

  withComputed((store) => {
    const positionById = computed(
      () => new Map(store.rows().map((r) => [r.playerId, r.position as string])),
    );
    const openPlayers = computed(() =>
      predictionPlayers(store.rows(), store.preparedBoard().expected, store.pickedIds()),
    );
    return { positionById, openPlayers };
  }),

  withMethods((store) => ({
    /** What the live prediction needs to know about these picks, the same as on the Draft page. */
    predictionFor(
      picks: readonly Pick<UpcomingPick, "pickNo" | "round" | "slot">[],
    ): PredictionInput {
      return {
        mode: store.settings().mode,
        players: store.openPlayers(),
        starterSlots: store.hasNeeds() ? countSlots(store.rosterTemplate()) : {},
        picks: picks.map(({ pickNo, round, slot }) => ({
          pickNo,
          round,
          manager: slot,
          filled: countByPosition(
            store.picks().flatMap((p) => (p.slot === slot ? [p.playerId] : [])),
            store.positionById(),
          ),
          habits: store.habitsBySlot().get(slot) ?? null,
        })),
      };
    },
  })),

  withMethods((store) => ({
    /** For the team on the clock, without the safety rule. */
    chancesOnClock(): Map<string, number> {
      const [chances] = predictPicks(
        store.predictionFor([
          {
            pickNo: store.currentPickNo(),
            round: store.currentRound(),
            slot: store.onClockSlot(),
          },
        ]),
      );
      return chances;
    },
  })),

  withMethods(
    (
      store,
      appStore = inject(AppStore),
      storage = inject(StorageService),
      playerNorm = inject(PlayerNormalizationService),
      sleeper = inject(SleeperService),
      history = inject(DraftHistoryStore),
      fantasyCalc = inject(FantasyCalcService),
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

      const addPick = (playerId: string, isUser: boolean): void => {
        const pickNo = store.currentPickNo();
        const round = roundForPick(pickNo, store.settings().teams);
        const pick: MockPick = { pickNo, round, slot: store.onClockSlot(), playerId, isUser };
        patchState(store, { picks: [...store.picks(), pick] });
      };

      const makeCpuPick = (): boolean => {
        const { mode, rounds } = store.settings();
        const chances = store.chancesOnClock();
        const positions = store
          .picks()
          .filter((p) => p.slot === store.onClockSlot())
          .flatMap((p) => store.positionById().get(p.playerId) ?? []);
        const weights =
          mode === "rookie"
            ? chances
            : applySafetyRule(chances, store.positionById(), {
                lineup: store.rosterTemplate(),
                positions,
                picksLeft: rounds - positions.length,
              });
        const playerId =
          drawPlayer(weights, createRng(mixSeed(store.seed(), store.currentPickNo()))) ??
          // Players without any value have no chance, but still fill the last rounds.
          store.availableRows()[0]?.playerId ??
          null;
        if (playerId === null) return false;
        addPick(playerId, false);
        return true;
      };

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
        const { mode } = settings;
        const isSuperflex = settings.format === "sf";
        const league = store.league();
        const rec = receptionPoints(null, league);
        // From May on people draft for the coming season, which starts in September.
        const season = Number(league?.season ?? rookieClass() - 1);
        const withProspects =
          mode === "startup" && settings.includeProspects && canIncludeProspects();
        const classYear =
          mode === "rookie"
            ? settings.rookieClass
            : withProspects
              ? defaultRookieClass()
              : undefined;
        const key = [isSuperflex, mode, rec, season, classYear].join("|");
        const cached = rowsCache.get(key);
        if (cached) return cached;

        let rows = await playerNorm.buildPlayerRows({
          format: { isSuperflex, mode, receptionPoints: rec },
          season,
          rookieClass: classYear,
        });
        if (classYear !== undefined && !rows.some((r) => r.rookie)) {
          throw new Error(`The ranking of the ${classYear} rookies could not be loaded.`);
        }
        if (withProspects) {
          const values = await firstValueFrom(
            fantasyCalc.getValues(isSuperflex ? "superflex-dynasty" : "1qb-dynasty"),
          );
          const placed = placeProspects(rows, values, classYear!);
          if (!placed) {
            throw new Error(
              `The values of the ${classYear} picks could not be loaded. Start without the ${classYear} rookies, or try again.`,
            );
          }
          rows = placed;
        }
        rowsCache.set(key, rows);
        return rows;
      };

      const fetchLeagueMates = ({ league_id }: League) =>
        forkJoin([sleeper.getLeagueRosters(league_id), sleeper.getLeagueUsers(league_id)]).pipe(
          map(([rosters, users]): LeagueMate[] => {
            const usersById = toMapById(users, "user_id");
            const userId = appStore.user()?.user_id;
            return rosters.flatMap(({ roster_id, owner_id }) =>
              owner_id && owner_id !== userId
                ? [
                    {
                      managerId: owner_id,
                      name: usersById[owner_id]?.display_name ?? `Roster ${roster_id}`,
                    },
                  ]
                : [],
            );
          }),
        );

      return {
        /** The draft does not wait for it; opponents take the habits once they are there. */
        loadLeagueMates: rxMethod<League | null>(
          pipe(
            tap(() => patchState(store, { leagueMates: [], leagueMatesFailed: false })),
            switchMap((league) =>
              league
                ? fetchLeagueMates(league).pipe(
                    tap((leagueMates) => {
                      patchState(store, { leagueMates });
                      history.load({ managerIds: leagueMates.map((m) => m.managerId), league });
                    }),
                    catchError(() => {
                      patchState(store, { leagueMatesFailed: true });
                      return EMPTY;
                    }),
                  )
                : EMPTY,
            ),
          ),
        ),
        /** Takes over the league's settings. Only the speed and the league mate switch stay. */
        setLeague(league: League | null): void {
          const saved = storage.getItem<Partial<MockDraftSettings>>(MOCK_SETTINGS_STORAGE_KEY);
          patchState(store, {
            league,
            settings: normalizeSettings(
              { speed: saved?.speed, likeLeagueMates: saved?.likeLeagueMates },
              defaultSettingsFromLeague(league),
            ),
          });
        },
        async loadLeagues(): Promise<void> {
          const user = appStore.user();
          const selected = appStore.selectedLeague();
          patchState(store, { leagues: selected ? [selected] : [], leaguesFailed: false });
          if (!user) return;
          const season = selected?.season ?? String(rookieClass() - 1);
          try {
            const leagues = await firstValueFrom(sleeper.getLeaguesByUserId(user.user_id, season));
            patchState(store, { leagues: sortLeaguesForSwitcher(leagues ?? [], selected) });
          } catch {
            patchState(store, { leaguesFailed: true });
          }
        },
        updateSettings(partial: Partial<MockDraftSettings>): void {
          const before = store.settings();
          const rounds =
            partial.mode && partial.mode !== before.mode
              ? roundsForMock(partial.mode, store.league())
              : before.rounds;
          const settings = normalizeSettings({ ...before, rounds, ...partial }, before);
          patchState(store, { settings });
          const { speed, likeLeagueMates } = settings;
          storage.setItem(MOCK_SETTINGS_STORAGE_KEY, { speed, likeLeagueMates });
        },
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
        draftPlayer(playerId: string): void {
          if (!store.isUserTurn() || store.pickedIds().has(playerId)) return;
          if (!store.rowById().has(playerId)) return;
          addPick(playerId, true);
          patchState(store, { searchQuery: "" });
          runCpu();
        },
        undo(): void {
          if (!store.picks().some((p) => p.isUser)) return;
          cancelTimer();
          patchState(store, { picks: undoLastUserPick(store.picks()), phase: "drafting" });
          runCpu();
        },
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
  withHooks((store, appStore = inject(AppStore)) => ({
    onInit(): void {
      store.setLeague(appStore.selectedLeague());
      onLeagueChange(() => {
        const selected = appStore.selectedLeague();
        // A running draft keeps its league.
        if (store.phase() === "setup" && store.league()?.league_id !== selected?.league_id) {
          store.setLeague(selected);
        }
        void store.loadLeagues();
      });
      store.loadLeagueMates(
        computed(() => (store.settings().likeLeagueMates ? store.league() : null), {
          // The league object is replaced when its data is refreshed.
          equal: (a, b) => a?.league_id === b?.league_id,
        }),
      );
    },
    onDestroy(): void {
      store.stop();
    },
  })),
);
