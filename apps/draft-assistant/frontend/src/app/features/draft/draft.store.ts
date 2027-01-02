import { computed, DestroyRef, effect, inject, untracked } from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from "@ngrx/signals";
import { forkJoin, firstValueFrom, of } from "rxjs";
import { catchError, debounceTime, distinctUntilChanged, map, switchMap } from "rxjs/operators";
import { isSleeperRookieDraft } from "../../core/adapters/sleeper/sleeper-draft.util";
import { SleeperService } from "../../core/adapters/sleeper/sleeper.service";
import {
  DraftPlayerRow,
  League,
  LeagueRoster,
  LeagueUser,
  SleeperDraft,
  SleeperDraftPick,
  SleeperTradedPick,
  TierSource,
} from "../../core/models";
import { isSuperflexDraft, receptionPoints, resolveDraftMode } from "./utils/draft-format.util";
import { mapRosterAvatarIds } from "./draft-board-grid/draft-board-grid.util";
import { AppStore, onLeagueChange } from "../../core/state/app.store";
import { StorageService } from "../../core/services/storage.service";
import { DraftHistoryStore } from "../../core/services/draft-history/draft-history.store";
import type { CurrentDraft } from "../../core/services/draft-history/draft-history.util";
import { PlayerNormalizationService } from "../../core/services/player-normalization.service";
import { ConsensusAggregatorService } from "../../core/services/consensus-aggregator.service";
import { NflverseService } from "../../core/adapters/nflverse/nflverse.service";
import { CfbdService, normalizeCfbdName } from "../../core/adapters/cfbd/cfbd.service";
import { DraftMcService, McSimRequest } from "../../core/services/draft-mc.service";
import { buildRookieScoreMap } from "./utils/rookie-score.util";
import { ExplanationSignals, generateExplanation } from "./score-explanation.util";
import { boardSignals } from "./utils/board-signals.util";
import { fullNameOf } from "../../core/utils/player-name.util";
import { buildEffScoreInputs, computeEffScores } from "./utils/efficiency-score.util";
import { buildSchemeFitMap } from "./utils/scheme-fit.util";
import { runHazardFactors } from "./utils/board-state.util";
import { toErrorMessage } from "../../core/utils/error.util";
import { togglePositionFilter } from "../../core/utils/position-filter.util";
import { toMapById } from "../../core/utils/array-mapping.util";
import { DraftSortSource, rankForSortSource, sortBySortSource } from "./draft-sort.util";
import { DraftMode, DRAFT_MODE_LABELS, NEED_WEIGHTS } from "./config/mode-weights";
import {
  buildRookieScoreInputs,
  buildRosterFillInfo,
  buildSchemeFitInputs,
  computeNeedMultipliers,
  computeSmartNeeds,
  countByeWeeks,
  qbNameByTeam,
  StarterSlotNeed,
  computeStarterSlotNeeds,
} from "./utils/wcs-pipeline.util";
import { countByPosition, positionStarterNeeds } from "./utils/starter-needs.util";
import { TeamRoster } from "./utils/roster-strength.util";
import {
  currentPickNumber,
  isUserOnClock,
  nextUserPick,
  openPicksBefore,
  roundForPick,
} from "./utils/pick-order.util";
import { BoardTierInfo, computeBoardTiers, headingTiers } from "./board-tier.util";
import { prepareBoard, scoreBoard, sortByRanking } from "./utils/draft-score.util";
import {
  likelyPlayers,
  type LikelyPicks,
  starterSlotsOf,
  type UpcomingPick,
  upcomingPicks,
} from "./utils/likely-picks.util";
import { managerHabits } from "./utils/draft-habits.util";
import { oddsHabitFactors } from "./utils/pick-prediction.util";
import { MyRankingsRepository } from "../my-rankings/my-rankings.repository";
import { avoidLast, MyRankingContext } from "../my-rankings/my-rankings.util";

export type DraftPositionFilter = "QB" | "RB" | "WR" | "TE";
export type DraftSourceMode = "league" | "direct";
export type { DraftMode, DraftSortSource };
export { DRAFT_MODE_LABELS };

export { rankForSortSource };

export interface DraftPlayerDisplayRow extends DraftPlayerRow {
  isDrafted: boolean;
  availabilityRisk: "safe" | "at-risk" | "gone";
  isGoingSoon: boolean;
}

export interface BestAvailableEntry {
  position: DraftPositionFilter;
  player: DraftPlayerRow | null;
  availabilityRisk: "safe" | "at-risk" | "gone";
}

export interface TierDropAlert {
  id: string;
  position: DraftPositionFilter;
  droppedTier: number;
  nextTier: number | null;
  createdAt: number;
}

interface SelectDraftOptions {
  rookieHint?: boolean;
  source?: DraftSourceMode;
}

interface DraftState {
  loading: boolean;
  error: string | null;
  staleData: boolean;
  selectedLeagueId: string | null;
  draftSource: DraftSourceMode | null;
  drafts: SleeperDraft[];
  selectedDraftId: string | null;
  draftStatus: string | null;
  rosterDisplayNames: Record<string, string>;
  rosterAvatarIds: Record<string, string | null>;
  playerNameMap: Record<string, string>;
  picks: SleeperDraftPick[];
  tradedPicks: SleeperTradedPick[];
  rows: DraftPlayerRow[];
  selectedPositions: DraftPositionFilter[];
  rookiesOnly: boolean;
  starredPlayerIds: string[];
  lastUpdatedAt: number | null;
  tierSource: TierSource;
  sortSource: DraftSortSource;
  searchQuery: string;
  neededPositionsOnly: boolean;
  tierDropAlerts: TierDropAlert[];
  draftMode: DraftMode;
  existingRosterPlayerIds: string[];
  leagueRosters: TeamRoster[];
  /** Sleeper user ID of each roster's owner. A roster without an owner has no entry. */
  rosterOwnerIds: Record<number, string>;
  selectedDetailPlayerId: string | null;
}

const RECOMMENDATION_COUNT = 30;
const DEFAULT_POSITIONS: DraftPositionFilter[] = ["QB", "RB", "WR", "TE"];
/** A manual mode choice counts for one draft only. */
const draftModeStorageKey = (draftId: string): string => `draftAssistant.draftMode.${draftId}`;
const leagueStorageKey = (
  name: "selectedDraft" | "draftStars" | "sortSource" | "positions",
  leagueId: string,
): string => `draftAssistant.${name}.${leagueId}`;
const SORT_SOURCES: DraftSortSource[] = [
  "combinedTier",
  "sleeperRank",
  "ktcRank",
  "flockRank",
  "combinedPositionalTier",
  "adpDelta",
  "valueGap",
  "fpAdpRank",
  "weightedComposite",
];
/** These sorts are no value orders, so they have no board tiers. */
const SORTS_WITHOUT_TIERS: DraftSortSource[] = [
  "adpDelta",
  "valueGap",
  "combinedTier",
  "combinedPositionalTier",
];
/** A finished draft is not polled. */
const POLL_INTERVAL_MS: Record<string, number> = {
  drafting: 1000,
  pre_draft: 5000,
  scheduled: 5000,
  paused: 5000,
};
const VALID_DRAFT_MODES: DraftMode[] = ["startup", "rookie", "redraft"];

function toTeamRosters(rosters: readonly LeagueRoster[]): TeamRoster[] {
  return rosters.map((r) => ({ rosterId: r.roster_id, playerIds: r.players ?? [] }));
}

const pickedIds = (picks: readonly SleeperDraftPick[]): Set<string> =>
  new Set(picks.map((pick) => pick.player_id).filter((id) => !!id));

function isDraftMode(value: unknown): value is DraftMode {
  return VALID_DRAFT_MODES.includes(value as DraftMode);
}

function riskLabel(pAvailAtNext: number | null): "safe" | "at-risk" {
  return pAvailAtNext !== null && pAvailAtNext < 0.5 ? "at-risk" : "safe";
}

const NO_DRAFT = {
  loading: false,
  error: null,
  staleData: false,
  selectedDraftId: null,
  draftStatus: null,
  picks: [],
  tradedPicks: [],
  rows: [],
  starredPlayerIds: [],
  lastUpdatedAt: null,
} satisfies Partial<DraftState>;

const NO_LEAGUE = {
  rosterDisplayNames: {},
  rosterAvatarIds: {},
  leagueRosters: [],
  rosterOwnerIds: {},
  existingRosterPlayerIds: [],
} satisfies Partial<DraftState>;

export const DraftStore = signalStore(
  withState<DraftState>({
    ...NO_DRAFT,
    ...NO_LEAGUE,
    selectedLeagueId: null,
    draftSource: null,
    drafts: [],
    playerNameMap: {},
    selectedPositions: DEFAULT_POSITIONS,
    rookiesOnly: false,
    tierSource: "flock",
    sortSource: "weightedComposite",
    searchQuery: "",
    neededPositionsOnly: false,
    tierDropAlerts: [],
    draftMode: "startup",
    selectedDetailPlayerId: null,
  }),
  withComputed((store, appStore = inject(AppStore)) => {
    const selectedDraft = computed(
      () => store.drafts().find((d) => d.draft_id === store.selectedDraftId()) ?? null,
    );
    const userDraftSlot = computed((): number | null => {
      const userId = appStore.user()?.user_id;
      const slot = userId ? selectedDraft()?.draft_order?.[userId] : null;
      return typeof slot === "number" && slot > 0 ? slot : null;
    });
    const userRosterId = computed((): number | null => {
      const rosterId = selectedDraft()?.slot_to_roster_id?.[String(userDraftSlot())];
      return typeof rosterId === "number" ? rosterId : null;
    });
    return {
      selectedDraft,
      userDraftSlot,
      userRosterId,
      /** The league of the draft; null for a draft opened by its link. */
      draftLeague: computed((): League | null => {
        const league = appStore.selectedLeague();
        return league?.league_id === store.selectedLeagueId() ? league : null;
      }),
      pickedPlayerIds: computed(() => pickedIds(store.picks())),
      nextPickNumber: computed(() => currentPickNumber(store.picks())),
      isUserOnClock: computed((): boolean => {
        const draft = selectedDraft();
        const slot = userDraftSlot();
        return !!draft && slot !== null
          ? isUserOnClock(draft, store.picks(), store.tradedPicks(), slot)
          : false;
      }),
      userNextPickNumber: computed((): number | null => {
        const draft = selectedDraft();
        const slot = userDraftSlot();
        return draft && slot !== null
          ? nextUserPick(draft, store.picks(), store.tradedPicks(), slot)
          : null;
      }),
      myPickIds: computed(() => {
        const rosterId = userRosterId();
        return pickedIds(
          rosterId === null ? [] : store.picks().filter((p) => p.roster_id === rosterId),
        );
      }),
      rosterFill: computed(() =>
        buildRosterFillInfo(
          appStore.selectedLeague()?.roster_positions ?? [],
          store.picks(),
          userRosterId(),
          store.rows(),
          store.existingRosterPlayerIds(),
        ),
      ),
    };
  }),

  withComputed((store) => {
    /** The manager of each roster, by Sleeper user ID. Traded picks name the roster, too. */
    const managerIdByRoster = computed((): Map<number, string> => {
      const { draft_order, slot_to_roster_id } = store.selectedDraft() ?? {};
      const fromDraft = Object.entries(draft_order ?? {}).flatMap(([userId, slot]) => {
        const rosterId = slot_to_roster_id?.[String(slot)];
        return typeof rosterId === "number" ? [[rosterId, userId] as const] : [];
      });
      // A roster can change hands after the draft order was set.
      const fromLeague = Object.entries(store.rosterOwnerIds()).map(
        ([rosterId, userId]) => [Number(rosterId), userId] as const,
      );
      return new Map([...fromDraft, ...fromLeague]);
    });
    return {
      isSuperflex: computed(() => isSuperflexDraft(store.selectedDraft(), store.draftLeague())),
      managerIdByRoster,
      /** Everybody in the opened draft; empty until it has loaded. */
      managerIds: computed(
        (): string[] => {
          const draft = store.selectedDraft();
          if (!draft || store.loading()) return [];
          const ids = [...managerIdByRoster().values(), ...Object.keys(draft.draft_order ?? {})];
          return [...new Set(ids)].sort();
        },
        // Each poll brings a new draft object with the same managers.
        { equal: (a, b) => a.join() === b.join() },
      ),
    };
  }),

  withComputed((store, history = inject(DraftHistoryStore)) => {
    // Each poll brings new objects with the same content, and a prediction takes a while.
    const picksMade = computed(() => store.picks(), {
      equal: (a, b) =>
        a.length === b.length &&
        a.every((p, i) => p.player_id === b[i].player_id && p.roster_id === b[i].roster_id),
    });
    const upcoming = computed(
      (): UpcomingPick[] => {
        const draft = store.selectedDraft();
        return draft
          ? upcomingPicks(draft, picksMade(), store.tradedPicks(), store.userDraftSlot())
          : [];
      },
      { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
    );
    const managerIdBySlot = computed(
      () =>
        new Map(
          Object.entries(store.selectedDraft()?.draft_order ?? {}).map(([id, slot]) => [slot, id]),
        ),
      { equal: (a, b) => JSON.stringify([...a]) === JSON.stringify([...b]) },
    );
    const managerIdOf = ({ slot, rosterId }: UpcomingPick): string | null =>
      (rosterId === null ? undefined : store.managerIdByRoster().get(rosterId)) ??
      managerIdBySlot().get(slot) ??
      null;

    const currentDraft = computed(
      (): CurrentDraft => ({
        mode: store.draftMode(),
        superflex: store.isSuperflex(),
        ownLeagueIds: history.ownLeagueIds(),
        now: Date.now(),
      }),
      // Each poll brings a new draft object.
      {
        equal: (a, b) =>
          a.mode === b.mode && a.superflex === b.superflex && a.ownLeagueIds === b.ownLeagueIds,
      },
    );

    const habitsByManager = computed(() => {
      const current = currentDraft();
      return new Map(
        [...history.draftsByManager()].map(([id, drafts]) => [
          id,
          managerHabits(id, drafts, current),
        ]),
      );
    });

    return {
      picksMade,
      /** What earlier drafts are weighted against. */
      currentDraft,
      /** The open picks before the user's next turn with their managers and habits. */
      upcomingManagerPicks: computed(() =>
        upcoming().map((pick) => {
          const managerId = managerIdOf(pick);
          return { ...pick, managerId, habits: habitsByManager().get(managerId ?? "") ?? null };
        }),
      ),
    };
  }),

  withComputed(
    (
      store,
      aggregator = inject(ConsensusAggregatorService),
      appStore = inject(AppStore),
      nflverse = inject(NflverseService),
      cfbd = inject(CfbdService),
      mcService = inject(DraftMcService),
      sleeperService = inject(SleeperService),
      myRankingsRepo = inject(MyRankingsRepository),
    ) => {
      /** Decides the sources and the user's own ranking. */
      const format = computed(() => ({ mode: store.draftMode(), superflex: store.isSuperflex() }));
      const myRanking = computed((): MyRankingContext | null =>
        myRankingsRepo.contextFor(format()),
      );

      const playerStatsMap = toSignal(nflverse.playerStats$, {
        initialValue: new Map(),
      });

      const cfbdMetricsByName = toSignal(cfbd.rookieMetricsByName$, { initialValue: new Map() });

      // A Sleeper outage must not break the draft score.
      const trendingRaw = toSignal(
        sleeperService.getTrendingPlayers("add", 100).pipe(catchError(() => of([]))),
        { initialValue: [] as { player_id: string; count: number }[] },
      );
      const trendingTopTenMap = computed(
        () =>
          new Map(
            trendingRaw()
              .slice(0, 10)
              .map((t) => [t.player_id, t.count]),
          ),
      );
      const pfrStatsMap = toSignal(nflverse.pfrAdvStats$, { initialValue: new Map() });
      const ngsStatsMap = toSignal(nflverse.ngsStats$, { initialValue: new Map() });
      const ffOppMap = toSignal(nflverse.ffOpportunity$, { initialValue: new Map() });
      const draftPicksMap = toSignal(nflverse.draftPicks$, { initialValue: new Map() });

      /** Values, expected picks and tiers; constant while picks come in. */
      const preparedBoard = computed(() =>
        prepareBoard(store.rows(), format(), { aggregator, myRanking: myRanking() }),
      );
      const baseValueByPlayer = computed(() => preparedBoard().base);

      const opponentPicks = computed((): number[] | null => {
        const next = store.userNextPickNumber();
        // The user's own pick on the clock is not an opponent's pick.
        return next === null
          ? null
          : openPicksBefore(store.picks(), next).slice(store.isUserOnClock() ? 1 : 0);
      });

      const positionById = computed(
        () => new Map(store.rows().map((r) => [r.playerId, r.position as string])),
      );
      const hazardFactors = computed(() => runHazardFactors(store.picks(), positionById()));

      const habitFactors = computed(() => {
        const habitsByPick = new Map(
          store.upcomingManagerPicks().map(({ pickNo, habits }) => [pickNo, habits]),
        );
        const teams = Number(store.selectedDraft()?.settings?.["teams"]);
        const picks = (opponentPicks() ?? []).map((pickNo) => ({
          round: roundForPick(pickNo, teams),
          habits: habitsByPick.get(pickNo) ?? null,
        }));
        return oddsHabitFactors(store.rows(), picks);
      });

      const myPickRows = computed(() =>
        store.rows().filter((row) => store.myPickIds().has(row.playerId)),
      );
      const userQbByTeam = computed(() => {
        const existing = new Set(store.existingRosterPlayerIds());
        return qbNameByTeam([
          ...store.rows().filter((row) => existing.has(row.playerId)),
          ...myPickRows(),
        ]);
      });
      const userByeWeekCounts = computed(() => countByeWeeks(myPickRows()));

      const smartNeeds = computed(() =>
        computeSmartNeeds({
          mode: store.draftMode(),
          rosterPositions: appStore.selectedLeague()?.roster_positions ?? [],
          leagueRosters: store.leagueRosters(),
          picks: store.picks(),
          userRosterId: store.userRosterId(),
          existingRosterPlayerIds: store.existingRosterPlayerIds(),
          rows: store.rows(),
          base: baseValueByPlayer(),
        }),
      );

      const needMultiplierByPlayer = computed((): Map<string, number> => {
        const smart = smartNeeds();
        const { configuredByPos, filledByPos } = store.rosterFill();
        return computeNeedMultipliers(
          store.rows(),
          store.draftMode(),
          configuredByPos,
          filledByPos,
          userQbByTeam(),
          userByeWeekCounts(),
          smart.active ? new Map(smart.needs.map((n) => [n.position, n])) : null,
        );
      });

      const effScoreByPlayer = computed((): Map<string, number | null> => {
        const rows = store.rows();
        const positions = new Map(rows.map((r) => [r.playerId, r.position]));
        const inputs = buildEffScoreInputs(
          rows.map((r) => r.playerId),
          positions,
          playerStatsMap(),
          pfrStatsMap(),
          ngsStatsMap(),
          ffOppMap(),
        );
        return computeEffScores(inputs);
      });

      const schemeFitByPlayer = computed(() =>
        buildSchemeFitMap(buildSchemeFitInputs(store.rows())),
      );

      const rookieScoreByPlayer = computed(() =>
        buildRookieScoreMap(
          buildRookieScoreInputs(store.rows(), draftPicksMap(), cfbdMetricsByName()),
        ),
      );

      const scoreByPlayer = computed(() =>
        scoreBoard({
          rows: store.rows(),
          board: preparedBoard(),
          pickedIds: store.pickedPlayerIds(),
          opponentPicks: opponentPicks(),
          needMultipliers: needMultiplierByPlayer(),
          hazardFactors: hazardFactors(),
          habitFactors: habitFactors(),
          avoidIds: myRanking()?.avoidIds ?? null,
        }),
      );
      const weightedCompositeByPlayer = computed(
        () => new Map([...scoreByPlayer()].map(([playerId, s]) => [playerId, s.score])),
      );

      const rankedAvailable = computed((): DraftPlayerRow[] => {
        const picked = store.pickedPlayerIds();
        return sortByRanking(
          store.rows().filter((r) => !picked.has(r.playerId)),
          preparedBoard().tiers,
          scoreByPlayer(),
        );
      });

      const rankingPlaceByPlayer = computed(
        () => new Map(rankedAvailable().map((r, i) => [r.playerId, i + 1])),
      );

      const wcsSignalsByPlayer = computed((): Map<string, ExplanationSignals> => {
        const byeWeekCounts = userByeWeekCounts();
        const { delta } = NEED_WEIGHTS[store.draftMode()];
        const signals = boardSignals({
          rows: store.rows(),
          ranked: rankedAvailable(),
          board: preparedBoard(),
          scores: scoreByPlayer(),
          needMultipliers: needMultiplierByPlayer(),
          picks: store.picks(),
          currentPickNumber: store.nextPickNumber(),
          mode: store.draftMode(),
          qbByTeam: userQbByTeam(),
          cfbdByName: cfbdMetricsByName(),
          nflDraftPicks: draftPicksMap(),
        });
        for (const { playerId, byeWeek } of store.rows()) {
          const signal = signals.get(playerId);
          if (!signal) continue;
          signal.effScore = effScoreByPlayer().get(playerId) ?? null;
          if (signal.effScore !== null) {
            signal.effDisplayStats = {
              wopr: playerStatsMap().get(playerId)?.wopr,
              cpoe: ngsStatsMap().get(playerId)?.cpoe,
              weightedOpportunity: ffOppMap().get(playerId)?.weighted_opportunity,
            };
          }
          signal.byeWeekCluster =
            delta > 0 && byeWeek != null && (byeWeekCounts.get(byeWeek) ?? 0) >= 3;
          signal.trendingAdds = trendingTopTenMap().get(playerId) ?? null;
        }
        return signals;
      });

      const wcsExplanationByPlayer = computed((): Map<string, string> => {
        const out = new Map<string, string>();
        for (const [playerId, signals] of wcsSignalsByPlayer()) {
          const explanation = generateExplanation(signals);
          if (explanation) out.set(playerId, explanation);
        }
        return out;
      });

      // The player open in the detail drawer is always simulated, because the drawer shows the
      // survival odds.
      const mcTriggerSignal = computed((): McSimRequest | null => {
        const pickNumbers = opponentPicks();
        if (!pickNumbers || pickNumbers.length === 0) return null;
        const scores = scoreByPlayer();
        const { expected, tiers } = preparedBoard();
        const undrafted = rankedAvailable().filter((r) => scores.has(r.playerId));
        const top3 = undrafted.slice(0, 3);
        const selectedDetailPlayerId = store.selectedDetailPlayerId();
        const selectedInPool =
          selectedDetailPlayerId !== null &&
          undrafted.some((r) => r.playerId === selectedDetailPlayerId);

        const topScores = top3.map((r) => scores.get(r.playerId)!.score);
        const isTie =
          top3.length >= 2 &&
          top3.every((r) => tiers.get(r.playerId) === tiers.get(top3[0].playerId)) &&
          Math.max(...topScores) - Math.min(...topScores) <= 2;
        const tieBreakTargets = isTie ? top3.map((r) => r.playerId) : [];

        const targetPlayerIds = new Set<string>(tieBreakTargets);
        if (selectedInPool && selectedDetailPlayerId !== null) {
          targetPlayerIds.add(selectedDetailPlayerId);
        }
        if (targetPlayerIds.size === 0) return null;

        const simPlayers = undrafted.flatMap((r) => {
          const pick = expected.get(r.playerId);
          return pick
            ? [
                {
                  playerId: r.playerId,
                  ...pick,
                  hazardFactor: hazardFactors()[r.position] ?? 1,
                  habitFactors: habitFactors().get(r.playerId),
                },
              ]
            : [];
        });
        const simPlayerIds = new Set(simPlayers.map((player) => player.playerId));
        const validTargetPlayerIds = [...targetPlayerIds].filter((playerId) =>
          simPlayerIds.has(playerId),
        );
        if (validTargetPlayerIds.length === 0) return null;

        return {
          players: simPlayers,
          pickNumbers,
          targetPlayerIds: validTargetPlayerIds,
          trials: 1000,
        };
      });

      const mcReqKey = (req: McSimRequest | null): string =>
        req === null
          ? "null"
          : JSON.stringify([
              req.pickNumbers,
              [...req.targetPlayerIds].sort(),
              // They change when the draft history has loaded.
              req.players
                .filter((p) => req.targetPlayerIds.includes(p.playerId))
                .map((p) => p.habitFactors),
            ]);

      const mcConfidenceByPlayer = toSignal(
        toObservable(mcTriggerSignal).pipe(
          distinctUntilChanged((a, b) => mcReqKey(a) === mcReqKey(b)),
          debounceTime(150),
          switchMap((req) => (req ? mcService.runSimulation(req) : of({ confidence: [] }))),
          map((result) => {
            const m = new Map<string, number>();
            for (const { playerId, survivalRate } of result.confidence) {
              m.set(playerId, survivalRate);
            }
            return m;
          }),
          catchError(() => of(new Map<string, number>())),
        ),
        { initialValue: new Map<string, number>() },
      );

      return {
        smartNeeds,
        myRanking,
        baseValueByPlayer,
        preparedBoard,
        scoreByPlayer,
        rankedAvailable,
        rankingPlaceByPlayer,
        /** True while the ranking order stands in for a missing ADP list. */
        adpFromRanking: computed(() => store.rows().length > 0 && preparedBoard().adpFromRanking),
        needMultiplierByPlayer,
        effScoreByPlayer,
        weightedCompositeByPlayer,
        wcsSignalsByPlayer,
        wcsExplanationByPlayer,
        mcConfidenceByPlayer,
        playerStatsMap,
        pfrStatsMap,
        ngsStatsMap,
        ffOppMap,
        draftPicksMap,
        enrichedRows: computed((): DraftPlayerRow[] => {
          const baseMap = baseValueByPlayer();
          const scores = scoreByPlayer();
          const { tiers } = preparedBoard();
          const schemeMap = schemeFitByPlayer();
          const rookieMap = rookieScoreByPlayer();
          const cfbdMap = cfbdMetricsByName();
          return store.rows().map((row) => {
            const base = baseMap.get(row.playerId);
            const score = scores.get(row.playerId);
            const cfbd = cfbdMap.get(normalizeCfbdName(row.fullName)) ?? null;
            return {
              ...row,
              baseValue: base?.baseValue ?? null,
              baseValueDivergence: base?.divergence ?? null,
              pAvailAtNext: score?.pAvailAtNext ?? null,
              waitingBonus: score?.waitingBonus ?? null,
              rankingTier: tiers.get(row.playerId) ?? null,
              weightedCompositeScore: score?.score ?? null,
              rookieScore: rookieMap.get(row.playerId) ?? null,
              schemeFit: schemeMap.get(row.playerId) ?? null,
              dominatorRating: cfbd?.dominatorRating ?? null,
              breakoutAge: cfbd?.breakoutAge ?? null,
              ras: cfbd?.ras ?? null,
            };
          });
        }),
      };
    },
  ),

  withComputed((store) => {
    const starterSlots = computed(
      (): Record<string, number> => {
        const draft = store.selectedDraft();
        return draft ? starterSlotsOf(draft, store.draftLeague()) : {};
      },
      { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) },
    );
    return {
      /** What each manager before the user's next turn will probably take. */
      likelyPicks: computed((): LikelyPicks[] => {
        const picks = store.picksMade();
        const made = pickedIds(picks);
        const { expected, adpFromRanking } = store.preparedBoard();
        const positionById = new Map(store.rows().map((r) => [r.playerId, r.position as string]));
        const players = store.rows().flatMap(({ playerId, position }) => {
          const pick = expected.get(playerId);
          return pick && !made.has(playerId) ? [{ playerId, position, expected: pick }] : [];
        });
        const filledBy = ({ slot, rosterId }: UpcomingPick) => {
          const own = picks.filter((p) =>
            rosterId === null ? p.draft_slot === slot : p.roster_id === rosterId,
          );
          const before = store.leagueRosters().find((r) => r.rosterId === rosterId);
          const ids = [...(before?.playerIds ?? []), ...own.map((p) => p.player_id)];
          return countByPosition(ids, positionById);
        };
        const predicted = store.upcomingManagerPicks().map((pick) => ({
          ...pick,
          manager: pick.slot,
          filled: filledBy(pick),
        }));
        const likely = likelyPlayers(
          { players, starterSlots: starterSlots(), picks: predicted },
          adpFromRanking,
        );
        return predicted.map(({ pickNo, round, slot, rosterId, managerId, habits }, i) => ({
          pickNo,
          round,
          slot,
          rosterId,
          managerId,
          isOnClock: pickNo === currentPickNumber(picks),
          draftCount: habits?.draftCount ?? 0,
          players: likely[i],
        }));
      }),
    };
  }),

  withComputed((store) => {
    const listedRows = computed(() => {
      const selected = new Set<string>(store.selectedPositions());
      return store
        .enrichedRows()
        .filter((row) => selected.has(row.position) && (!store.rookiesOnly() || row.rookie));
    });
    const openRows = computed(() =>
      listedRows().filter((row) => !store.pickedPlayerIds().has(row.playerId)),
    );
    const starterNeeds = computed(() => {
      const { configuredByPos, filledByPos } = store.rosterFill();
      return positionStarterNeeds(configuredByPos, filledByPos);
    });
    /** Best first; players to avoid come last. */
    const rankedOpenRows = computed(() => {
      const byId = new Map(store.enrichedRows().map((r) => [r.playerId, r]));
      const avoidIds = store.myRanking()?.avoidIds;
      const ranked = store
        .rankedAvailable()
        .map((row) => byId.get(row.playerId) ?? row)
        .filter((row) => !store.rookiesOnly() || row.rookie);
      return avoidIds ? avoidLast(ranked, (r) => avoidIds.has(r.playerId)) : ranked;
    });
    const neededPositions = computed((): Set<string> => {
      const { active, needs } = store.smartNeeds();
      if (!active) return new Set(DEFAULT_POSITIONS.filter((pos) => starterNeeds()[pos].open > 0));
      const needed = needs.filter((need) => need.isNeed);
      // The filter must never be empty, so it falls back to the weakest position.
      return new Set((needed.length ? needed : needs.slice(0, 1)).map((need) => need.position));
    });

    return {
      positionalNeeds: computed((): StarterSlotNeed[] => {
        const { configuredByPos, filledByPos } = store.rosterFill();
        return computeStarterSlotNeeds(configuredByPos, filledByPos);
      }),

      allPlayerRows: computed((): DraftPlayerDisplayRow[] => {
        const query = store.searchQuery().toLowerCase().trim();
        const neededOnly = store.neededPositionsOnly();
        const goingSoonThreshold = store.nextPickNumber() + 2; // within the next 3 picks
        const { expected } = store.preparedBoard();

        return listedRows()
          .filter((row) => !neededOnly || neededPositions().has(row.position))
          .filter((row) => !query || row.fullName.toLowerCase().includes(query))
          .sort((a, b) => sortBySortSource(a, b, store.sortSource()))
          .map((row) => {
            const isDrafted = store.pickedPlayerIds().has(row.playerId);
            const expectedPick = expected.get(row.playerId)?.mean ?? Infinity;
            return {
              ...row,
              isDrafted,
              availabilityRisk: isDrafted ? "gone" : riskLabel(row.pAvailAtNext),
              isGoingSoon: !isDrafted && expectedPick <= goingSoonThreshold,
            };
          });
      }),

      /** Search and "Needs only" are view filters and must not renumber the tiers. */
      boardTierByPlayer: computed((): Map<string, BoardTierInfo> => {
        const src = store.sortSource();
        const usesRankingTiers = src === "weightedComposite" || store.myRanking() !== null;
        if (!usesRankingTiers && SORTS_WITHOUT_TIERS.includes(src)) return new Map();
        const pool = [...openRows()].sort((a, b) => sortBySortSource(a, b, src));
        return usesRankingTiers
          ? headingTiers(pool, store.preparedBoard().tiers)
          : computeBoardTiers(pool.map((row) => ({ ...row, score: row.baseValue })));
      }),

      recommendations: computed(() => rankedOpenRows().slice(0, RECOMMENDATION_COUNT)),

      starredRows: computed(() => {
        const stars = new Set(store.starredPlayerIds());
        return openRows()
          .filter((row) => stars.has(row.playerId))
          .sort((a, b) => sortBySortSource(a, b, "ktcRank"));
      }),

      myRosterRows: computed(() =>
        store.enrichedRows().filter((row) => store.myPickIds().has(row.playerId)),
      ),

      pickBoard: computed(() => [...store.picks()].sort((a, b) => a.pick_no - b.pick_no)),

      bestAvailableByPosition: computed((): BestAvailableEntry[] => {
        const { active, needs } = store.smartNeeds();
        const weakness = new Map<string, number>(needs.map((n) => [n.position, n.rankFraction]));
        const urgency = (pos: DraftPositionFilter): number =>
          active ? (weakness.get(pos) ?? 0) : starterNeeds()[pos].open;

        return DEFAULT_POSITIONS.filter((pos) => store.selectedPositions().includes(pos))
          .sort((a, b) => urgency(b) - urgency(a))
          .map((position) => {
            const player = rankedOpenRows().find((r) => r.position === position) ?? null;
            return { position, player, availabilityRisk: riskLabel(player?.pAvailAtNext ?? null) };
          });
      }),
    };
  }),
  withMethods(
    (
      store,
      appStore = inject(AppStore),
      sleeper = inject(SleeperService),
      storage = inject(StorageService),
      playerNorm = inject(PlayerNormalizationService),
      destroyRef = inject(DestroyRef),
    ) => {
      let pollHandle: ReturnType<typeof setTimeout> | undefined;
      let refreshInFlight = false;

      let modeRequest = 0;

      const modeFor = (
        draft: SleeperDraft | null,
        league: League | null,
        rookieHint = false,
      ): DraftMode => {
        const saved = draft ? storage.getRawItem(draftModeStorageKey(draft.draft_id)) : null;
        if (isDraftMode(saved)) return saved;
        return rookieHint ? "rookie" : resolveDraftMode(draft, league);
      };

      const loadRows = (
        draft: SleeperDraft | null,
        league: League | null,
        mode: DraftMode,
        season: string,
      ): Promise<DraftPlayerRow[]> =>
        playerNorm.buildPlayerRows({
          format: {
            isSuperflex: isSuperflexDraft(draft, league),
            mode,
            receptionPoints: receptionPoints(draft, league),
          },
          season: Number(season),
        });

      const stopPolling = (): void => clearTimeout(pollHandle);

      const scheduleNextPoll = (): void => {
        stopPolling();
        const interval = POLL_INTERVAL_MS[store.draftStatus()?.toLowerCase().trim() ?? ""];
        if (destroyRef.destroyed || !store.selectedDraftId() || !interval) return;
        pollHandle = setTimeout(() => void refreshDraft(), interval);
      };

      const mapRosterDisplayNames = (
        rosters: LeagueRoster[],
        users: LeagueUser[],
      ): Record<string, string> => {
        const usersById = toMapById(users, "user_id");

        return Object.fromEntries(
          rosters.map(({ roster_id, owner_id }) => [
            roster_id,
            usersById[owner_id ?? ""]?.display_name ?? `Roster ${roster_id}`,
          ]),
        );
      };

      const normalizePicks = (
        draft: SleeperDraft,
        picks: SleeperDraftPick[],
      ): SleeperDraftPick[] => {
        const slotMap = draft.slot_to_roster_id ?? {};

        return picks
          .filter((pick) => !!pick.player_id)
          .map((pick) => ({
            ...pick,
            roster_id: pick.roster_id ?? slotMap[String(pick.draft_slot)] ?? null,
          }))
          .sort((a, b) => a.pick_no - b.pick_no);
      };

      const fetchDraft = async (draftId: string) => {
        const [draft, picks, tradedPicks] = await firstValueFrom(
          forkJoin([
            sleeper.getDraft(draftId),
            sleeper.getDraftPicks(draftId),
            sleeper.getTradedDraftPicks(draftId).pipe(catchError(() => of([]))),
          ]),
        );
        return { draft, picks: normalizePicks(draft, picks), tradedPicks };
      };

      const fetchLeague = async (leagueId: string) => {
        const [rosters, users] = await firstValueFrom(
          forkJoin([sleeper.getLeagueRosters(leagueId), sleeper.getLeagueUsers(leagueId)]),
        );
        const userId = appStore.user()?.user_id;
        return {
          rosterDisplayNames: mapRosterDisplayNames(rosters, users),
          rosterAvatarIds: mapRosterAvatarIds(rosters, users),
          leagueRosters: toTeamRosters(rosters),
          rosterOwnerIds: Object.fromEntries(
            rosters.flatMap((r) => (r.owner_id ? [[r.roster_id, r.owner_id]] : [])),
          ),
          existingRosterPlayerIds:
            (userId ? rosters.find((r) => r.owner_id === userId)?.players : null) ?? [],
        };
      };

      const chooseDraftId = (leagueId: string, drafts: SleeperDraft[]): string | null => {
        const savedDraftId = storage.getRawItem(leagueStorageKey("selectedDraft", leagueId));
        const newestFirst = [...drafts].sort((a, b) => (b.start_time ?? 0) - (a.start_time ?? 0));
        const chosen =
          drafts.find((draft) => draft.draft_id === savedDraftId) ??
          drafts.find((draft) => draft.status === "drafting") ??
          newestFirst[0];
        return chosen?.draft_id ?? null;
      };

      const upsertDraft = (drafts: SleeperDraft[], draft: SleeperDraft): SleeperDraft[] => {
        return drafts.some((existing) => existing.draft_id === draft.draft_id)
          ? drafts.map((existing) => (existing.draft_id === draft.draft_id ? draft : existing))
          : [draft, ...drafts];
      };

      const loadStarredPlayerIds = (leagueId: string | null): string[] => {
        const saved = leagueId
          ? storage.getItem<string[]>(leagueStorageKey("draftStars", leagueId))
          : null;
        return Array.isArray(saved) ? saved : [];
      };

      const loadSortSource = (leagueId: string): DraftSortSource => {
        const saved = storage.getRawItem(leagueStorageKey("sortSource", leagueId));
        return SORT_SOURCES.find((source) => source === saved) ?? "weightedComposite";
      };

      const loadSavedPositions = (leagueId: string): DraftPositionFilter[] => {
        const saved = storage.getItem<DraftPositionFilter[]>(
          leagueStorageKey("positions", leagueId),
        );
        const valid = Array.isArray(saved)
          ? saved.filter((p) => DEFAULT_POSITIONS.includes(p))
          : [];
        return valid.length > 0 ? valid : DEFAULT_POSITIONS;
      };

      const loadPlayerNames = async (): Promise<Record<string, string>> => {
        const players = await firstValueFrom(sleeper.getAllPlayers());
        return Object.fromEntries(
          Object.entries(players)
            .map(([id, player]) => [id, fullNameOf(player)])
            .filter(([, name]) => name.length > 0),
        );
      };

      const detectTierDrops = (
        picked: ReadonlySet<string>,
        previouslyPicked: ReadonlySet<string>,
      ): TierDropAlert[] => {
        const { tiers } = store.preparedBoard();
        const rows = store.rows().filter((row) => tiers.has(row.playerId));
        // One poll can bring several picks from the same tier.
        const alerts = new Map<string, TierDropAlert>();
        for (const { playerId, position } of rows) {
          if (!picked.has(playerId) || previouslyPicked.has(playerId)) continue;
          const droppedTier = tiers.get(playerId)!;
          const openTiers = rows
            .filter((row) => row.position === position && !picked.has(row.playerId))
            .map((row) => tiers.get(row.playerId)!);
          if (openTiers.includes(droppedTier)) continue;
          const createdAt = Date.now();
          alerts.set(`${position}-${droppedTier}`, {
            id: `${position}-${droppedTier}-${createdAt}`,
            position,
            droppedTier,
            nextTier: openTiers.length > 0 ? Math.min(...openTiers) : null,
            createdAt,
          });
        }
        return [...alerts.values()];
      };

      const refreshDraft = async (): Promise<void> => {
        const selectedDraftId = store.selectedDraftId();
        if (refreshInFlight || !selectedDraftId) return;

        refreshInFlight = true;
        try {
          const { draft, picks, tradedPicks } = await fetchDraft(selectedDraftId);
          const newAlerts = detectTierDrops(pickedIds(picks), store.pickedPlayerIds());

          patchState(store, {
            draftStatus: draft.status ?? null,
            drafts: upsertDraft(store.drafts(), draft),
            picks,
            tradedPicks,
            staleData: false,
            lastUpdatedAt: Date.now(),
            error: null,
            tierDropAlerts: [...store.tierDropAlerts(), ...newAlerts],
          });
        } catch {
          patchState(store, {
            staleData: true,
            error: "Failed to refresh draft state. Retrying automatically.",
          });
        } finally {
          refreshInFlight = false;
          scheduleNextPoll();
        }
      };

      const loadForLeague = async (selectedLeague: League): Promise<void> => {
        const { league_id: leagueId, season } = selectedLeague;
        patchState(store, {
          loading: true,
          error: null,
          staleData: false,
          selectedLeagueId: leagueId,
          picks: [],
          tradedPicks: [],
        });

        try {
          const [league, drafts] = await Promise.all([
            fetchLeague(leagueId),
            firstValueFrom(sleeper.getLeagueDrafts(leagueId)),
          ]);
          const selectedDraftId = chooseDraftId(leagueId, drafts);
          const loaded = selectedDraftId ? await fetchDraft(selectedDraftId) : null;
          const draft = loaded?.draft ?? null;
          const draftMode = modeFor(draft, selectedLeague);
          const rows = await loadRows(draft, selectedLeague, draftMode, season);

          patchState(store, {
            ...league,
            loading: false,
            draftSource: selectedDraftId ? "league" : store.draftSource(),
            drafts: draft ? upsertDraft(drafts, draft) : drafts,
            selectedDraftId,
            draftStatus: draft?.status ?? null,
            rows,
            picks: loaded?.picks ?? [],
            tradedPicks: loaded?.tradedPicks ?? [],
            draftMode,
            rookiesOnly: draft ? isSleeperRookieDraft(draft) : false,
            starredPlayerIds: loadStarredPlayerIds(leagueId),
            sortSource: loadSortSource(leagueId),
            selectedPositions: loadSavedPositions(leagueId),
            lastUpdatedAt: Date.now(),
          });

          if (selectedDraftId) {
            storage.setRawItem(leagueStorageKey("selectedDraft", leagueId), selectedDraftId);
          }
        } catch (error: unknown) {
          patchState(store, {
            loading: false,
            error: toErrorMessage(error, "Failed to load draft data."),
          });
        } finally {
          scheduleNextPoll();
        }
      };

      const resetForNoLeague = (): void => {
        stopPolling();
        patchState(store, {
          ...NO_DRAFT,
          ...NO_LEAGUE,
          selectedLeagueId: null,
          draftSource: null,
          drafts: [],
        });
      };

      return {
        async loadForSelectedLeague(): Promise<void> {
          const selectedLeague = appStore.selectedLeague();
          if (selectedLeague) await loadForLeague(selectedLeague);
          else resetForNoLeague();
        },
        async selectDraft(draftId: string, options?: SelectDraftOptions): Promise<void> {
          const selectedLeague = appStore.selectedLeague();
          const fallbackLeagueId = store.selectedLeagueId() ?? selectedLeague?.league_id ?? null;

          patchState(store, {
            selectedDraftId: draftId,
            loading: true,
            error: null,
          });

          try {
            const { draft, picks, tradedPicks } = await fetchDraft(draftId);
            const selectedLeagueId = draft.league_id || fallbackLeagueId;
            const league = selectedLeague?.league_id === selectedLeagueId ? selectedLeague : null;
            const season =
              draft.season ?? selectedLeague?.season ?? String(new Date().getFullYear());
            const draftMode = modeFor(draft, league, options?.rookieHint);
            const [playerNameMap, rows, leagueData] = await Promise.all([
              loadPlayerNames(),
              loadRows(draft, league, draftMode, season),
              selectedLeagueId ? fetchLeague(selectedLeagueId).catch(() => NO_LEAGUE) : NO_LEAGUE,
            ]);

            patchState(store, {
              ...leagueData,
              loading: false,
              selectedLeagueId,
              draftSource: options?.source ?? store.draftSource() ?? "league",
              playerNameMap,
              rows,
              drafts: upsertDraft(store.drafts(), draft),
              draftStatus: draft.status ?? null,
              picks,
              tradedPicks,
              draftMode,
              rookiesOnly: options?.rookieHint || isSleeperRookieDraft(draft),
              starredPlayerIds: loadStarredPlayerIds(selectedLeagueId),
              staleData: false,
              lastUpdatedAt: Date.now(),
            });

            if (selectedLeagueId) {
              storage.setRawItem(leagueStorageKey("selectedDraft", selectedLeagueId), draftId);
            }
          } catch (error: unknown) {
            patchState(store, {
              loading: false,
              error: toErrorMessage(error, "Failed to load draft details."),
            });
          } finally {
            scheduleNextPoll();
          }
        },
        async refreshNow(): Promise<void> {
          await refreshDraft();
        },
        retry(): void {
          void (store.selectedDraftId() ? refreshDraft() : this.loadForSelectedLeague());
        },
        setDraftSource(source: DraftSourceMode): void {
          patchState(store, { draftSource: source, error: null });
        },
        /**
         * The mode decides which values and ADP are loaded, so mode and player rows change
         * together.
         */
        async setDraftMode(draftMode: DraftMode): Promise<void> {
          const draft = store.selectedDraft();
          if (draft) storage.setRawItem(draftModeStorageKey(draft.draft_id), draftMode);
          const request = ++modeRequest;
          if (store.rows().length === 0) {
            patchState(store, { draftMode });
            return;
          }
          const season =
            draft?.season ?? appStore.selectedLeague()?.season ?? String(new Date().getFullYear());
          try {
            const rows = await loadRows(draft, store.draftLeague(), draftMode, season);
            const stale =
              request !== modeRequest || store.selectedDraft()?.draft_id !== draft?.draft_id;
            if (!stale) patchState(store, { draftMode, rows });
          } catch (error: unknown) {
            patchState(store, { error: toErrorMessage(error, "Failed to load player data.") });
          }
        },
        setTierSource(tierSource: TierSource): void {
          patchState(store, { tierSource });
        },
        togglePosition(position: DraftPositionFilter): void {
          const next = togglePositionFilter(store.selectedPositions(), position);
          patchState(store, { selectedPositions: next });
          const leagueId = store.selectedLeagueId();
          if (leagueId) storage.setItem(leagueStorageKey("positions", leagueId), next);
        },
        setRookiesOnly(value: boolean): void {
          patchState(store, { rookiesOnly: value });
        },
        setSortSource(sortSource: DraftSortSource): void {
          patchState(store, { sortSource });
          const leagueId = store.selectedLeagueId();
          if (leagueId) storage.setRawItem(leagueStorageKey("sortSource", leagueId), sortSource);
        },
        toggleStar(playerId: string): void {
          const current = store.starredPlayerIds();
          const next = current.includes(playerId)
            ? current.filter((id) => id !== playerId)
            : [...current, playerId];

          patchState(store, { starredPlayerIds: next });

          const leagueId = store.selectedLeagueId();
          if (leagueId) storage.setItem(leagueStorageKey("draftStars", leagueId), next);
        },
        resetSession(): void {
          stopPolling();
          const leagueId = store.selectedLeagueId();
          if (leagueId) {
            for (const name of [
              "selectedDraft",
              "draftStars",
              "sortSource",
              "positions",
            ] as const) {
              storage.removeItem(leagueStorageKey(name, leagueId));
            }
          }
          patchState(store, {
            ...NO_DRAFT,
            sortSource: "combinedTier",
            selectedPositions: DEFAULT_POSITIONS,
            searchQuery: "",
            neededPositionsOnly: false,
            tierDropAlerts: [],
          });
        },
        stopPolling,
        setSearchQuery(query: string): void {
          patchState(store, { searchQuery: query });
        },
        toggleNeededPositionsOnly(): void {
          patchState(store, { neededPositionsOnly: !store.neededPositionsOnly() });
        },
        dismissTierAlert(id: string): void {
          patchState(store, {
            tierDropAlerts: store.tierDropAlerts().filter((a) => a.id !== id),
          });
        },
        selectDetailPlayer(id: string | null): void {
          patchState(store, { selectedDetailPlayerId: id });
        },
      };
    },
  ),
  withHooks({
    onInit(store, history = inject(DraftHistoryStore)) {
      onLeagueChange(() => void store.loadForSelectedLeague());
      effect(() => {
        const managerIds = store.managerIds();
        if (managerIds.length === 0) return;
        untracked(() => history.load({ managerIds, league: store.draftLeague() }));
      });
    },
    onDestroy: (store) => store.stopPolling(),
  }),
);
