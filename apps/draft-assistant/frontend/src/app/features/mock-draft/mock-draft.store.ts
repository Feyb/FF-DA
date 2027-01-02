import { computed, inject } from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from "@ngrx/signals";
import { rxMethod } from "@ngrx/signals/rxjs-interop";
import {
  catchError,
  EMPTY,
  filter,
  firstValueFrom,
  forkJoin,
  map,
  pipe,
  switchMap,
  tap,
} from "rxjs";
import type { DraftPlayerRow, League, SleeperDraftPick } from "../../core/models";
import { FantasyCalcService } from "../../core/adapters/fantasycalc/fantasycalc.service";
import { SleeperService } from "../../core/adapters/sleeper/sleeper.service";
import { injectCurrentDraft } from "../../core/services/draft-history/current-draft";
import { DraftHistoryStore } from "../../core/services/draft-history/draft-history.store";
import { toMapById } from "../../core/utils/array-mapping.util";
import { managerHabits, type ManagerHabits } from "../draft/utils/draft-habits.util";
import { enrichedRowsOf, injectDraftScores } from "../draft/utils/draft-scores";
import {
  currentPickNumber,
  nextUserPick,
  pickNumberFor,
  pickOwners,
  roundForPick,
} from "../draft/utils/pick-order.util";
import {
  type LikelyPicks,
  likelyPicksOf,
  predictionPlayers,
  type UpcomingPick,
  upcomingPicks,
} from "../draft/utils/likely-picks.util";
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
import { generateExplanation } from "../draft/score-explanation.util";
import { prepareBoard } from "../draft/utils/draft-score.util";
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
  mixSeed,
  MockDraftSettings,
  MockPick,
  MockPosition,
  normalizeSettings,
  roundsForMock,
  SPEED_DELAY_MS,
  starterTemplate,
  undoLastUserPick,
} from "./mock-draft-engine.util";
import {
  describeMockDraft,
  type DraftSituation,
  type MockDraftDescription,
} from "./mock-draft-description.util";
import { type LeagueDraft, LeagueDraftLoader, type LeagueDrafts } from "./league-draft.loader";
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
  rosterId: number;
  name: string;
  isUser: boolean;
  players: { pick: MockPick; row: DraftPlayerRow | null }[];
}

export interface MockBoardCell {
  pickNo: number;
  round: number;
  /** The team that owns the pick, in another team's column after a trade. */
  rosterId: number | null;
  isUser: boolean;
  tradedTo: string | null;
  pick: MockPick | null;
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
  rosterId: number;
  name: string;
  avatarId: string | null;
}

const keptPlayer = ({ player_id, metadata }: SleeperDraftPick): MockPick["keptPlayer"] => ({
  fullName:
    [metadata?.["first_name"], metadata?.["last_name"]].filter(Boolean).join(" ") || player_id,
  position: metadata?.["position"] ?? "",
});

const toSleeperPick = (pick: MockPick): SleeperDraftPick => ({
  player_id: pick.playerId,
  roster_id: pick.rosterId,
  round: pick.round,
  pick_no: pick.pickNo,
  is_keeper: pick.isKeeper,
});

interface MockDraftState {
  phase: MockPhase;
  error: string | null;
  /** The league that the mock takes its settings from. The app can have another one selected. */
  league: League | null;
  /** The leagues of the user, or only the selected one while they are not loaded. */
  leagues: League[];
  leaguesFailed: boolean;
  settings: MockDraftSettings;
  /** Of the league with the ID in it, which is the mock league once they are loaded. */
  loadedDrafts: LeagueDrafts | null;
  /** For the next start. A draft that was started keeps its own. */
  situation: DraftSituation | null;
  started: MockDraftDescription | null;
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
  selectedDetailPlayerId: string | null;
}

export const MockDraftStore = signalStore(
  withState<MockDraftState>({
    phase: "setup",
    error: null,
    league: null,
    leagues: [],
    leaguesFailed: false,
    settings: defaultSettingsFromLeague(null),
    loadedDrafts: null,
    situation: null,
    started: null,
    userSlot: 1,
    seed: 1,
    allRows: [],
    rows: [],
    picks: [],
    searchQuery: "",
    positionFilter: "ALL",
    leagueMates: [],
    leagueMatesFailed: false,
    selectedDetailPlayerId: null,
  }),
  withComputed((store) => {
    const description = computed(
      () => store.started() ?? describeMockDraft(store.settings(), store.situation()),
    );
    const draft = computed(() => description().draft);
    const tradedPicks = computed(() => description().tradedPicks);
    const owners = computed(() => pickOwners(draft(), tradedPicks()));
    const slotByRoster = computed(
      () =>
        new Map(
          Object.entries(draft().slot_to_roster_id).map(([slot, rosterId]) => [
            rosterId,
            Number(slot),
          ]),
        ),
    );
    const userRosterId = computed(() => draft().slot_to_roster_id[String(store.userSlot())]);
    const sleeperPicks = computed(() => store.picks().map(toSleeperPick));
    const totalPicks = computed(() => store.settings().teams * store.settings().rounds);
    const currentPickNo = computed(() => currentPickNumber(sleeperPicks()));
    const pickedIds = computed(() => new Set(store.picks().map((p) => p.playerId)));
    const rowById = computed(() => new Map(store.allRows().map((r) => [r.playerId, r])));
    const availableRows = computed(() => store.rows().filter((r) => !pickedIds().has(r.playerId)));
    const onClockRosterId = computed(() => owners().get(currentPickNo())?.rosterId ?? null);
    const isUserTurn = computed(
      () =>
        store.phase() === "drafting" &&
        currentPickNo() <= totalPicks() &&
        onClockRosterId() === userRosterId(),
    );
    const rosterTemplate = computed(() =>
      starterTemplate(store.settings().format, store.league()?.roster_positions),
    );
    const leagueDrafts = computed(() => {
      const drafts = store.loadedDrafts();
      return drafts && drafts.leagueId === store.league()?.league_id ? drafts : null;
    });
    return {
      leagueDraftsLoading: computed(() => store.league() !== null && leagueDrafts() === null),
      /** The league's unfinished draft of the chosen type, used or not. */
      leagueDraft: computed(
        (): LeagueDraft | null => leagueDrafts()?.byMode[store.settings().mode] ?? null,
      ),
      hasLeagueOrder: computed(() => description().hasLeagueOrder),
      /** The seat of the user's team, or null if the user can choose one. */
      leagueSeat: computed(() => description().userSlot),
      draft,
      tradedPicks,
      owners,
      sleeperPicks,
      userRosterId,
      totalPicks,
      currentPickNo,
      currentRound: computed(() => roundForPick(currentPickNo(), store.settings().teams)),
      pickedIds,
      rowById,
      availableRows,
      onClockRosterId,
      /** The seat of the team on the clock. After a trade the pick is in another column. */
      onClockSlot: computed(() => slotByRoster().get(onClockRosterId() ?? NaN) ?? null),
      isUserTurn,
      rosterTemplate,
      /** A rookie mock has no rosters that the starting spots could be compared with. */
      hasNeeds: computed(() => store.settings().mode !== "rookie"),
      userNextPickNumber: computed(() =>
        nextUserPick(draft(), sleeperPicks(), tradedPicks(), store.userSlot()),
      ),
    };
  }),

  withComputed((store, history = inject(DraftHistoryStore)) => {
    const mateBySlot = computed((): Map<number, LeagueMate> => {
      const { teams, likeLeagueMates } = store.settings();
      if (!likeLeagueMates) return new Map();
      if (store.hasLeagueOrder()) {
        const mateByRoster = new Map(store.leagueMates().map((mate) => [mate.rosterId, mate]));
        return new Map(
          Object.entries(store.draft().slot_to_roster_id).flatMap(([slot, rosterId]) => {
            const mate = mateByRoster.get(rosterId);
            return mate && Number(slot) !== store.userSlot() ? [[Number(slot), mate] as const] : [];
          }),
        );
      }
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
    const mateByRoster = computed(
      () =>
        new Map(
          [...mateBySlot()].map(([slot, mate]) => [
            store.draft().slot_to_roster_id[String(slot)],
            mate,
          ]),
        ),
    );
    const currentDraft = injectCurrentDraft(() => {
      const { mode, format } = store.settings();
      return { mode, superflex: format === "sf" };
    });
    const habitsBySlot = computed((): Map<number, ManagerHabits> => {
      const drafts = history.draftsByManager();
      return new Map(
        [...mateBySlot()].flatMap(([slot, { managerId }]) => {
          const habits = managerHabits(managerId, drafts.get(managerId) ?? [], currentDraft());
          return habits ? [[slot, habits] as const] : [];
        }),
      );
    });
    return {
      leagueMatesAvailable: computed(() => store.league() !== null),
      mateBySlot,
      habitsBySlot,
      currentDraft,
      /** Empty while the opponents stand for nobody. */
      managerIdByRoster: computed(
        () => new Map([...mateByRoster()].map(([rosterId, mate]) => [rosterId, mate.managerId])),
      ),
      rosterAvatarIds: computed(() =>
        Object.fromEntries(
          [...mateByRoster()].map(([rosterId, mate]) => [String(rosterId), mate.avatarId]),
        ),
      ),
      /** The open picks before the user's next turn with their managers and habits. */
      upcomingManagerPicks: computed(() =>
        upcomingPicks(
          store.draft(),
          store.sleeperPicks(),
          store.tradedPicks(),
          store.userSlot(),
        ).map((pick) => ({
          ...pick,
          managerId: mateByRoster().get(pick.rosterId ?? NaN)?.managerId ?? null,
          habits: habitsBySlot().get(pick.slot) ?? null,
        })),
      ),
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

      const userRoster = computed(() =>
        store
          .picks()
          .filter((p) => p.rosterId === store.userRosterId())
          .flatMap((p) => store.rowById().get(p.playerId) ?? []),
      );

      const needMultiplierByPlayer = computed((): Map<string, number> => {
        const rows = store.rows();
        if (!store.hasNeeds()) return new Map(rows.map((r) => [r.playerId, 1]));
        const mode = store.settings().mode;
        const picks = store.sleeperPicks();
        const { configuredByPos, filledByPos } = buildRosterFillInfo(
          store.rosterTemplate(),
          picks,
          store.userRosterId(),
          store.allRows(),
          [],
        );
        // Same needs as in a real league, where every mock team starts with an empty roster.
        const smart = computeSmartNeeds({
          mode,
          rosterPositions: store.rosterTemplate(),
          leagueRosters: Object.values(store.draft().slot_to_roster_id).map((rosterId) => ({
            rosterId,
            playerIds: [],
          })),
          picks,
          userRosterId: store.userRosterId(),
          existingRosterPlayerIds: [],
          rows,
          base: preparedBoard().base,
        });
        return computeNeedMultipliers(
          rows,
          mode,
          configuredByPos,
          filledByPos,
          qbNameByTeam(userRoster()),
          countByeWeeks(userRoster()),
          smart.active ? new Map(smart.needs.map((n) => [n.position, n])) : null,
        );
      });

      const scores = injectDraftScores({
        rows: store.rows,
        board: preparedBoard,
        picks: store.sleeperPicks,
        pickedIds: store.pickedIds,
        teams: computed(() => store.settings().teams),
        userNextPickNumber: store.userNextPickNumber,
        isUserOnClock: store.isUserTurn,
        upcomingManagerPicks: store.upcomingManagerPicks,
        needMultiplierByPlayer,
        avoidIds: computed(() => myRanking()?.avoidIds ?? null),
        selectedDetailPlayerId: store.selectedDetailPlayerId,
        simulateTies: false,
      });

      return {
        preparedBoard,
        baseValueByPlayer,
        adpByPlayer: computed(() => preparedBoard().adp),
        needMultiplierByPlayer,
        ...scores,
        enrichedRows: enrichedRowsOf({
          rows: store.allRows,
          board: preparedBoard,
          scores: scores.scoreByPlayer,
          cfbdByName: cfbdMetricsByName,
          nflDraftPicks: draftPicksMap,
        }),
        recommendations: computed((): MockRecommendation[] => {
          if (!store.isUserTurn()) return [];
          const ranked = scores.rankedAvailable();
          const signals = boardSignals({
            rows: ranked,
            ranked,
            board: preparedBoard(),
            scores: scores.scoreByPlayer(),
            needMultipliers: needMultiplierByPlayer(),
            picks: store.sleeperPicks(),
            currentPickNumber: store.currentPickNo(),
            mode: store.settings().mode,
            qbByTeam: qbNameByTeam(userRoster()),
            cfbdByName: cfbdMetricsByName(),
            nflDraftPicks: draftPicksMap(),
          });
          return ranked
            .filter((row) => signals.has(row.playerId))
            .slice(0, RECOMMENDATION_COUNT)
            .map((row) => ({
              row,
              adp: preparedBoard().adp.get(row.playerId) ?? null,
              wcs: scores.scoreByPlayer().get(row.playerId)!.score,
              explanation: generateExplanation(signals.get(row.playerId)!),
            }));
        }),
      };
    },
  ),

  withComputed((store) => ({
    playerList: computed((): MockListRow[] => {
      const q = store.searchQuery().toLowerCase().trim();
      const pos = store.positionFilter();
      return store
        .rankedAvailable()
        .filter((r) => pos === "ALL" || r.position === pos)
        .filter((r) => !q || r.fullName.toLowerCase().includes(q))
        .slice(0, MAX_LIST_ROWS)
        .map((row) => ({
          row,
          adp: store.adpByPlayer().get(row.playerId) ?? null,
          wcs: store.scoreByPlayer().get(row.playerId)?.score ?? null,
        }));
    }),

    teamRosters: computed((): MockTeamRoster[] => {
      const { teams } = store.settings();
      const rowById = store.rowById();
      const leagueName = store.league() ? "Team" : "CPU";
      const out: MockTeamRoster[] = Array.from({ length: teams }, (_, i) => ({
        slot: i + 1,
        rosterId: store.draft().slot_to_roster_id[String(i + 1)],
        name:
          i + 1 === store.userSlot()
            ? "You"
            : (store.mateBySlot().get(i + 1)?.name ?? `${leagueName} ${i + 1}`),
        isUser: i + 1 === store.userSlot(),
        players: [],
      }));
      const teamByRoster = new Map(out.map((team) => [team.rosterId, team]));
      for (const pick of store.picks()) {
        teamByRoster
          .get(pick.rosterId ?? NaN)
          ?.players.push({ pick, row: rowById.get(pick.playerId) ?? null });
      }
      return out;
    }),
  })),

  withComputed((store) => ({
    rosterDisplayNames: computed(() =>
      Object.fromEntries(store.teamRosters().map((team) => [String(team.rosterId), team.name])),
    ),

    /** Rounds × slots. A cell stays in the column of the slot, whoever owns the pick. */
    boardGrid: computed((): MockBoardCell[][] => {
      const draft = store.draft();
      const teams = store.teamRosters();
      const nameByRoster = new Map(teams.map((team) => [team.rosterId, team.name]));
      const pickByNo = new Map(store.picks().map((pick) => [pick.pickNo, pick]));
      return Array.from({ length: store.settings().rounds }, (_, i) =>
        teams.map((team): MockBoardCell => {
          const round = i + 1;
          const pickNo = pickNumberFor(draft, round, team.slot);
          const pick = pickByNo.get(pickNo) ?? null;
          const rosterId = pick?.rosterId ?? store.owners().get(pickNo)?.rosterId ?? null;
          return {
            pickNo,
            round,
            rosterId,
            isUser: rosterId === store.userRosterId(),
            tradedTo:
              rosterId === null || rosterId === team.rosterId
                ? null
                : (nameByRoster.get(rosterId) ?? `Roster ${rosterId}`),
            pick,
          };
        }),
      );
    }),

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
      const report = gradeDraftReport({
        draft: store.draft(),
        picks: store.sleeperPicks(),
        rows: store.allRows(),
        valueByPlayer: new Map(
          [...store.baseValueByPlayer()].map(([id, v]) => [id, v.baseValue] as const),
        ),
        rosterDisplayNames: Object.fromEntries(teams.map((t) => [t.rosterId, t.name])),
        rosterPositions: store.rosterTemplate(),
        userRosterId: store.userRosterId(),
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
      picks: readonly Pick<UpcomingPick, "pickNo" | "round" | "slot" | "rosterId">[],
    ): PredictionInput {
      return {
        mode: store.settings().mode,
        players: store.openPlayers(),
        starterSlots: store.hasNeeds() ? countSlots(store.rosterTemplate()) : {},
        picks: picks.map(({ pickNo, round, slot, rosterId }) => ({
          pickNo,
          round,
          manager: slot,
          filled: countByPosition(
            store.picks().flatMap((p) => (p.rosterId === rosterId ? [p.playerId] : [])),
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
            slot: store.onClockSlot() ?? 0,
            rosterId: store.onClockRosterId(),
          },
        ]),
      );
      return chances;
    },
  })),

  withComputed((store) => ({
    selectedDraft: store.draft,
    /** What each opponent before the user's next turn will probably take, without the safety rule. */
    likelyPicks: computed((): LikelyPicks[] => {
      const upcoming = store.upcomingManagerPicks();
      return likelyPicksOf(
        store.predictionFor(upcoming),
        upcoming.map((pick) => ({
          ...pick,
          draftCount: pick.managerId === null ? null : (pick.habits?.draftCount ?? 0),
        })),
        {
          adpFromRanking: store.preparedBoard().adpFromRanking,
          currentPickNo: store.currentPickNo(),
        },
      );
    }),
  })),

  withMethods(
    (
      store,
      appStore = inject(AppStore),
      storage = inject(StorageService),
      playerNorm = inject(PlayerNormalizationService),
      sleeper = inject(SleeperService),
      history = inject(DraftHistoryStore),
      leagueDraftLoader = inject(LeagueDraftLoader),
      fantasyCalc = inject(FantasyCalcService),
    ) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      const leagueDraftsLoading$ = toObservable(store.leagueDraftsLoading);
      const rowsCache = new Map<string, DraftPlayerRow[]>();

      const cancelTimer = (): void => {
        if (timer !== null) {
          clearTimeout(timer);
          timer = null;
        }
      };

      const isComplete = (): boolean =>
        store.currentPickNo() > store.totalPicks() || store.availableRows().length === 0;

      const addPick = (playerId: string, isUser: boolean): void => {
        const pickNo = store.currentPickNo();
        const round = roundForPick(pickNo, store.settings().teams);
        const rosterId = store.onClockRosterId();
        const pick: MockPick = { pickNo, round, rosterId, playerId, isUser, isKeeper: false };
        patchState(store, { picks: [...store.picks(), pick] });
      };

      const makeCpuPick = (): boolean => {
        const rosterId = store.onClockRosterId();
        const { mode } = store.settings();
        const chances = store.chancesOnClock();
        const positions = store
          .picks()
          .filter((p) => p.rosterId === rosterId)
          .flatMap((p) => store.positionById().get(p.playerId) ?? []);
        const made = new Set(store.picks().map((p) => p.pickNo));
        const picksLeft = [...store.owners()].filter(
          ([pickNo, owner]) => owner.rosterId === rosterId && !made.has(pickNo),
        ).length;
        const weights =
          mode === "rookie"
            ? chances
            : applySafetyRule(chances, store.positionById(), {
                lineup: store.rosterTemplate(),
                positions,
                picksLeft,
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
                      rosterId: roster_id,
                      name: usersById[owner_id]?.display_name ?? `Roster ${roster_id}`,
                      avatarId: usersById[owner_id]?.avatar ?? null,
                    },
                  ]
                : [],
            );
          }),
        );

      /** The form must not contradict the order, so its teams and rounds follow the draft. */
      const followLeagueDraft = (): void => {
        if (store.league() === null || store.leagueDraftsLoading()) return;
        const { useLeagueDraft, mode, rounds } = store.settings();
        const draft = store.leagueDraft();
        const used = useLeagueDraft && draft?.state === "ready" ? draft : null;
        if (!used) {
          patchState(store, { situation: null });
          return;
        }
        const isNew = used.situation !== store.situation();
        const isChosen = rounds !== roundsForMock(mode, store.league());
        const settings = {
          ...store.settings(),
          teams: used.teams,
          rounds: isNew && !isChosen ? (used.rounds ?? rounds) : rounds,
        };
        patchState(store, {
          situation: used.situation,
          settings: normalizeSettings(settings, store.settings()),
        });
      };

      return {
        loadLeagueDrafts: rxMethod<League | null>(
          pipe(
            switchMap((league) =>
              league ? leagueDraftLoader.load(league, appStore.user()?.user_id ?? null) : EMPTY,
            ),
            tap((loadedDrafts) => {
              patchState(store, { loadedDrafts });
              followLeagueDraft();
            }),
          ),
        ),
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
            situation: null,
            settings: normalizeSettings(
              { speed: saved?.speed, likeLeagueMates: saved?.likeLeagueMates },
              defaultSettingsFromLeague(league),
            ),
          });
          followLeagueDraft();
        },
        /**
         * The one way to give the mock a league's order, trades, keepers and the user's team. Counts
         * from the next start and ends when the league changes.
         */
        setSituation(situation: DraftSituation | null): void {
          patchState(store, { situation });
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
          followLeagueDraft();
          const { speed, likeLeagueMates } = settings;
          storage.setItem(MOCK_SETTINGS_STORAGE_KEY, { speed, likeLeagueMates });
        },
        async start(seed?: number): Promise<void> {
          cancelTimer();
          const resolvedSeed = (seed ?? Date.now()) >>> 0;
          patchState(store, {
            phase: "loading",
            error: null,
            started: null,
            picks: [],
            searchQuery: "",
            selectedDetailPlayerId: null,
          });
          try {
            if (store.leagueDraftsLoading()) {
              await firstValueFrom(leagueDraftsLoading$.pipe(filter((loading) => !loading)));
            }
            const settings = store.settings();
            const allRows = await loadRows(settings);
            const rows = buildMarketPool(allRows, settings.mode);
            if (rows.length === 0) throw new Error("No players with rankings available.");
            const started = describeMockDraft(settings, store.situation());
            const userSlot =
              started.userSlot ??
              settings.userSlot ??
              1 + Math.floor(createRng(mixSeed(resolvedSeed, -1))() * settings.teams);
            patchState(store, {
              allRows,
              rows,
              started,
              userSlot,
              seed: resolvedSeed,
              picks: started.keepers.map((keeper) => ({
                pickNo: keeper.pick_no,
                round: keeper.round,
                rosterId: keeper.roster_id ?? null,
                playerId: keeper.player_id,
                isUser: false,
                isKeeper: true,
                keptPlayer: keptPlayer(keeper),
              })),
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
          if (!store.isUserTurn()) return;
          if (!store.availableRows().some((r) => r.playerId === playerId)) return;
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
          patchState(store, {
            phase: "setup",
            started: null,
            picks: [],
            error: null,
            searchQuery: "",
            selectedDetailPlayerId: null,
          });
        },
        selectDetailPlayer(selectedDetailPlayerId: string | null): void {
          patchState(store, { selectedDetailPlayerId });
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
      store.loadLeagueDrafts(
        computed(() => store.league(), {
          equal: (a, b) => a?.league_id === b?.league_id,
        }),
      );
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
