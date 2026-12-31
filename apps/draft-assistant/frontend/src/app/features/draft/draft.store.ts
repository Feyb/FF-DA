import { computed, effect, inject } from "@angular/core";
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
import { AppStore } from "../../core/state/app.store";
import { StorageService } from "../../core/services/storage.service";
import { PlayerNormalizationService } from "../../core/services/player-normalization.service";
import { ConsensusAggregatorService } from "../../core/services/consensus-aggregator.service";
import { NflverseService } from "../../core/adapters/nflverse/nflverse.service";
import { CfbdService, normalizeCfbdName } from "../../core/adapters/cfbd/cfbd.service";
import { DraftMcService, McSimRequest } from "../../core/services/draft-mc.service";
import { buildRookieScoreMap } from "./utils/rookie-score.util";
import { ExplanationSignals, generateExplanation } from "./score-explanation.util";
import { buildEffScoreInputs, computeEffScores } from "./utils/efficiency-score.util";
import { buildSchemeFitMap } from "./utils/scheme-fit.util";
import {
  countRecentPositionPicks,
  POSITION_RUN_WINDOW,
  runHazardFactors,
} from "./utils/board-state.util";
import { toErrorMessage } from "../../core/utils/error.util";
import { togglePositionFilter } from "../../core/utils/position-filter.util";
import { toMapById } from "../../core/utils/array-mapping.util";
import { DraftValueSource, resolveDraftTier } from "./draft-ranking.util";
import {
  DraftSortSource,
  positionalRankForSortSource,
  rankForSortSource,
  sortBySortSource,
} from "./draft-sort.util";
import { DraftMode, DRAFT_MODE_LABELS, NEED_WEIGHTS } from "./config/mode-weights";
import {
  buildRookieScoreInputs,
  buildRosterFillInfo,
  buildSchemeFitInputs,
  computeNeedMultipliers,
  computeSmartNeeds,
  computeStarterSlotNeeds,
  positionStarterNeeds,
} from "./utils/wcs-pipeline.util";
import { TeamRoster } from "./utils/roster-strength.util";
import {
  currentPickNumber,
  isUserOnClock,
  nextUserPick,
  openPicksBefore,
} from "./utils/pick-order.util";
import { BoardTierInfo, computeBoardTiers, headingTiers } from "./board-tier.util";
import { prepareBoard, scoreBoard, sortByRanking } from "./utils/draft-score.util";
import { MyRankingsRepository } from "../my-rankings/my-rankings.repository";
import { avoidLast, MyRankingContext } from "../my-rankings/my-rankings.util";

export type DraftPositionFilter = "QB" | "RB" | "WR" | "TE";
export type DraftSourceMode = "league" | "direct";
export type { DraftMode, DraftSortSource, DraftValueSource };
export { DRAFT_MODE_LABELS };

export { positionalRankForSortSource, rankForSortSource };

/** A DraftPlayerRow enriched with runtime draft-session state for UI display. */
export interface DraftPlayerDisplayRow extends DraftPlayerRow {
  isDrafted: boolean;
  availabilityRisk: "safe" | "at-risk" | "gone";
  isGoingSoon: boolean;
}

/** Best-available entry for one position (REQ-BA-01 to REQ-BA-08). */
export interface BestAvailableEntry {
  position: DraftPositionFilter;
  player: DraftPlayerRow | null;
  availabilityRisk: "safe" | "at-risk" | "gone";
}

/** Tier drop alert (REQ-TD-01 to REQ-TD-07). */
export interface TierDropAlert {
  id: string;
  position: DraftPositionFilter;
  droppedTier: number;
  nextTier: number | null;
  createdAt: number;
}

/** Per-position roster need entry (REQ-PN-01 to REQ-PN-08). */
export interface PositionalNeedEntry {
  position: string;
  configured: number;
  filled: number;
  remaining: number;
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
  valueSource: DraftValueSource;
  sortSource: DraftSortSource;
  /** Search query for player list filtering (REQ-SN-01). */
  searchQuery: string;
  /** When true, show only positions with remaining roster slots (REQ-PL-11). */
  neededPositionsOnly: boolean;
  /** Active tier-drop alerts (REQ-TD-01 to REQ-TD-07). */
  tierDropAlerts: TierDropAlert[];
  /** Draft mode controls source weights, ContextMod severity, and NeedMultiplier params. */
  draftMode: DraftMode;
  /** Player IDs already on the user's dynasty roster before this draft started. */
  existingRosterPlayerIds: string[];
  /** Every league roster before this draft (Sleeper roster.players); [] without a league. */
  leagueRosters: TeamRoster[];
  /** Sleeper player ID currently shown in the detail drawer; null = closed. */
  selectedDetailPlayerId: string | null;
}

const RECOMMENDATION_COUNT = 30;
const DEFAULT_POSITIONS: DraftPositionFilter[] = ["QB", "RB", "WR", "TE"];
const BEST_AVAILABLE_POSITIONS: DraftPositionFilter[] = ["QB", "RB", "WR", "TE"];
/** A manual mode choice counts for one draft only (REQ-DM-03). */
const draftModeStorageKey = (draftId: string): string => `draftAssistant.draftMode.${draftId}`;
const VALID_DRAFT_MODES: DraftMode[] = ["startup", "rookie", "redraft"];

function toTeamRosters(rosters: readonly LeagueRoster[]): TeamRoster[] {
  return rosters.map((r) => ({ rosterId: r.roster_id, playerIds: r.players ?? [] }));
}

function isDraftMode(value: unknown): value is DraftMode {
  return VALID_DRAFT_MODES.includes(value as DraftMode);
}

/** "At risk" when the player is more likely gone than still there at the user's next pick (REQ-PA-05). */
function riskLabel(pAvailAtNext: number | null): "safe" | "at-risk" {
  return pAvailAtNext !== null && pAvailAtNext < 0.5 ? "at-risk" : "safe";
}

/** Generate a unique alert ID without module-level mutable state. */
function generateAlertId(position: string, tier: number): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `tier-drop-${crypto.randomUUID()}`;
  }
  return `tier-drop-${Date.now()}-${Math.random().toString(36).slice(2)}-${position}-${tier}`;
}

export const DraftStore = signalStore(
  withState<DraftState>({
    loading: false,
    error: null,
    staleData: false,
    selectedLeagueId: null,
    draftSource: null,
    drafts: [],
    selectedDraftId: null,
    draftStatus: null,
    rosterDisplayNames: {},
    rosterAvatarIds: {},
    playerNameMap: {},
    picks: [],
    tradedPicks: [] as SleeperTradedPick[],
    rows: [],
    selectedPositions: DEFAULT_POSITIONS,
    rookiesOnly: false,
    starredPlayerIds: [],
    lastUpdatedAt: null,
    tierSource: "flock",
    valueSource: "averageRank",
    sortSource: "weightedComposite" as DraftSortSource,
    searchQuery: "",
    neededPositionsOnly: false,
    tierDropAlerts: [],
    draftMode: "startup" as DraftMode,
    existingRosterPlayerIds: [] as string[],
    leagueRosters: [] as TeamRoster[],
    selectedDetailPlayerId: null as string | null,
  }),
  withComputed((store, appStore = inject(AppStore)) => ({
    selectedDraft: computed(
      () => store.drafts().find((d) => d.draft_id === store.selectedDraftId()) ?? null,
    ),
    pickedPlayerIds: computed(() => {
      const ids = new Set<string>();
      for (const pick of store.picks()) {
        if (pick.player_id) {
          ids.add(pick.player_id);
        }
      }
      return ids;
    }),

    /**
     * Derive the user's roster_id from draft_order and slot_to_roster_id.
     * Used to identify "my picks" (REQ-SM-04, REQ-SM-05).
     */
    userRosterId: computed((): number | null => {
      const userId = appStore.user()?.user_id;
      const draft = store.drafts().find((d) => d.draft_id === store.selectedDraftId()) ?? null;
      if (!userId || !draft) return null;
      const userSlot = draft.draft_order?.[userId];
      if (!userSlot || typeof userSlot !== "number") return null;
      const rosterId = draft.slot_to_roster_id?.[String(userSlot)];
      return typeof rosterId === "number" ? rosterId : null;
    }),

    /** Pick on the clock: the first pick not made yet (REQ-PO-04). */
    nextPickNumber: computed(() => currentPickNumber(store.picks())),

    userDraftSlot: computed((): number | null => {
      const userId = appStore.user()?.user_id;
      const draft = store.drafts().find((d) => d.draft_id === store.selectedDraftId());
      const slot = userId ? draft?.draft_order?.[userId] : null;
      return typeof slot === "number" && slot > 0 ? slot : null;
    }),
  })),
  withComputed((store) => ({
    isUserOnClock: computed((): boolean => {
      const draft = store.selectedDraft();
      const slot = store.userDraftSlot();
      return !!draft && slot !== null
        ? isUserOnClock(draft, store.picks(), store.tradedPicks(), slot)
        : false;
    }),

    /**
     * The user's next pick in the real pick order; while on the clock, the
     * following one (REQ-PA-02, REQ-PA-03, REQ-PO-01 to REQ-PO-03).
     */
    userNextPickNumber: computed((): number | null => {
      const draft = store.selectedDraft();
      const slot = store.userDraftSlot();
      return draft && slot !== null
        ? nextUserPick(draft, store.picks(), store.tradedPicks(), slot)
        : null;
    }),
  })),

  // Draft ranking (utils/draft-score.util.ts, shared with the mock draft): overall tier
  // first, then draft score = consensus value × roster need × (1 + waiting bonus).
  // NFL stats, age and college metrics are information only and never change the score.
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
      /**
       * The user's own ranking board for the current mode × format when "Use my
       * rankings" is on (REQ-MR-11). null = off or no board: the pipeline is untouched.
       */
      const myRanking = computed((): MyRankingContext | null => {
        const selected = appStore.selectedLeague();
        const league = selected?.league_id === store.selectedLeagueId() ? selected : null;
        const superflex = isSuperflexDraft(store.selectedDraft(), league);
        return myRankingsRepo.contextFor({ mode: store.draftMode(), superflex });
      });

      // Nflverse data signals — load once, shareReplay(1) inside the service.
      const playerStatsMap = toSignal(nflverse.playerStats$, {
        initialValue: new Map(),
      });

      // CFBD rookie metrics keyed by normalized player name.
      const cfbdMetricsByName = toSignal(cfbd.rookieMetricsByName$, { initialValue: new Map() });

      // Sleeper trending adds — top 100 most-added players in last 24 h.
      // catchError so a Sleeper outage never crashes the WCS pipeline.
      const trendingRaw = toSignal(
        sleeperService.getTrendingPlayers("add", 100).pipe(catchError(() => of([]))),
        { initialValue: [] as { player_id: string; count: number }[] },
      );
      const trendingTopTenMap = computed((): Map<string, number> => {
        const out = new Map<string, number>();
        for (const { player_id, count } of trendingRaw().slice(0, 10)) {
          out.set(player_id, count);
        }
        return out;
      });
      const pfrStatsMap = toSignal(nflverse.pfrAdvStats$, { initialValue: new Map() });
      const ngsStatsMap = toSignal(nflverse.ngsStats$, { initialValue: new Map() });
      const ffOppMap = toSignal(nflverse.ffOpportunity$, { initialValue: new Map() });
      const draftPicksMap = toSignal(nflverse.draftPicks$, { initialValue: new Map() });
      const rostersMap = toSignal(nflverse.rosters$, { initialValue: new Map() });

      // Bridge: normalized full_name → GSIS player_id (for player-detail drawer nflverse lookups).
      const nflverseGsisIdByName = computed((): Map<string, string> => {
        const m = new Map<string, string>();
        for (const r of rostersMap().values()) {
          if (r.full_name) m.set(normalizeCfbdName(r.full_name), r.player_id);
        }
        return m;
      });
      /** Values, expected picks and tiers; constant while picks come in. */
      const preparedBoard = computed(() =>
        prepareBoard(store.rows(), store.draftMode(), { aggregator, myRanking: myRanking() }),
      );
      const baseValueByPlayer = computed(() => preparedBoard().base);

      /** Opponents' picks before the user's next one; null when the user has no later pick. */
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

      // Maps NFL team code → QB name on the user's current roster (existing + session picks).
      // Shared between NeedMultiplier (γ stack-synergy) and wcsExplanationByPlayer (#12 template).
      const userQbByTeam = computed((): Map<string, string> => {
        const rowByPlayerId = new Map(store.rows().map((r) => [r.playerId, r]));
        const out = new Map<string, string>();
        for (const pid of store.existingRosterPlayerIds()) {
          const r = rowByPlayerId.get(pid);
          if (r?.position === "QB" && r.team) out.set(r.team, r.fullName);
        }
        const userRosterId = store.userRosterId();
        if (userRosterId !== null) {
          for (const pick of store.picks()) {
            if (pick.roster_id !== userRosterId || !pick.player_id) continue;
            const r = rowByPlayerId.get(pick.player_id);
            if (r?.position === "QB" && r.team) out.set(r.team, r.fullName);
          }
        }
        return out;
      });

      // Counts the user's drafted picks per bye week.
      // Shared between NeedMultiplier (δ bye-cluster penalty) and wcsExplanationByPlayer (#14 template).
      const userByeWeekCounts = computed((): Map<number, number> => {
        const rowByPlayerId = new Map(store.rows().map((r) => [r.playerId, r]));
        const userRosterId = store.userRosterId();
        const out = new Map<number, number>();
        if (userRosterId !== null) {
          for (const pick of store.picks()) {
            if (pick.roster_id !== userRosterId || !pick.player_id) continue;
            const r = rowByPlayerId.get(pick.player_id);
            if (r?.byeWeek != null) {
              out.set(r.byeWeek, (out.get(r.byeWeek) ?? 0) + 1);
            }
          }
        }
        return out;
      });

      /** Smart roster needs; inactive without league rosters, e.g. for a draft opened by URL. */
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

      // NeedMultiplier: roster-aware position need score per player.
      // Slot mode: clamp(1 + α·unfilledGap − β·stackedPenalty + γ·stackSynergy − δ·byeCluster)
      // Smart mode: the need term comes from league-relative strength (smartNeedTerm).
      const needMultiplierByPlayer = computed((): Map<string, number> => {
        const mode = store.draftMode();
        const smart = smartNeeds();
        const league = appStore.selectedLeague();
        const rosterPositions = league?.roster_positions ?? [];
        const { configuredByPos, filledByPos } = buildRosterFillInfo(
          rosterPositions,
          store.picks(),
          store.userRosterId(),
          store.rows(),
          store.existingRosterPlayerIds(),
        );

        return computeNeedMultipliers(
          store.rows(),
          mode,
          configuredByPos,
          filledByPos,
          userQbByTeam(),
          userByeWeekCounts(),
          smart.active ? new Map(smart.needs.map((n) => [n.position, n])) : null,
        );
      });

      // EffScore: position-specific composite from nflverse data (WOPR/YPRR/etc.).
      // Returns null for players with < 6 games (insufficient sample).
      const effScoreByPlayer = computed((): Map<string, number | null> => {
        const rows = store.rows();
        if (rows.length === 0) return new Map();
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

      // SchemeFit: positional archetype vs OC tendency profile.
      const schemeFitByPlayer = computed((): Map<string, number> => {
        const rows = store.rows();
        if (rows.length === 0) return new Map();
        return buildSchemeFitMap(buildSchemeFitInputs(rows));
      });

      // RookieScore: capital + CFBD composite for yearsExp ≤ 2 in rookie/startup mode.
      const rookieScoreByPlayer = computed((): Map<string, number | null> => {
        const rows = store.rows();
        if (rows.length === 0) return new Map();
        return buildRookieScoreMap(
          buildRookieScoreInputs(rows, draftPicksMap(), cfbdMetricsByName()),
        );
      });

      const scoreByPlayer = computed(() =>
        scoreBoard({
          rows: store.rows(),
          board: preparedBoard(),
          pickedIds: store.pickedPlayerIds(),
          opponentPicks: opponentPicks(),
          needMultipliers: needMultiplierByPlayer(),
          hazardFactors: hazardFactors(),
          avoidIds: myRanking()?.avoidIds ?? null,
        }),
      );
      const weightedCompositeByPlayer = computed(
        (): Map<string, number> =>
          new Map([...scoreByPlayer()].map(([playerId, s]) => [playerId, s.score])),
      );

      /** Undrafted players in ranking order: tier first, then draft score (REQ-TF-01). */
      const rankedAvailable = computed((): DraftPlayerRow[] => {
        const picked = store.pickedPlayerIds();
        return sortByRanking(
          store.rows().filter((r) => !picked.has(r.playerId)),
          preparedBoard().tiers,
          scoreByPlayer(),
        );
      });

      /**
       * Explanation signals per player — the inputs to `generateExplanation`.
       * Shared by the rule-based explanation (wcsExplanationByPlayer) and the
       * AI Draft context (ai-context.util).
       */
      const wcsSignalsByPlayer = computed((): Map<string, ExplanationSignals> => {
        const baseMap = baseValueByPlayer();
        const scores = scoreByPlayer();
        const { expected, tiers } = preparedBoard();
        const needMap = needMultiplierByPlayer();
        const effMap = effScoreByPlayer();
        const cfbdMap = cfbdMetricsByName();
        const leftInTier = new Map<string, number>();
        const tierKey = (row: DraftPlayerRow) => `${row.position}:${tiers.get(row.playerId)}`;
        for (const row of rankedAvailable()) {
          leftInTier.set(tierKey(row), (leftInTier.get(tierKey(row)) ?? 0) + 1);
        }
        const picksMap = draftPicksMap();
        const currentPickNumber = store.nextPickNumber();

        const recentPositions = countRecentPositionPicks(store.picks(), positionById()) as Record<
          "QB" | "RB" | "WR" | "TE",
          number
        >;

        // #12 StackSynergy — reuse the shared QB-by-team signal.
        const qbByTeam = userQbByTeam();
        // #14 ByeWeekCluster — reuse the shared bye-week histogram signal.
        const byeWeekCounts = userByeWeekCounts();
        const { delta } = NEED_WEIGHTS[store.draftMode()];
        const trendingMap = trendingTopTenMap();

        const out = new Map<string, ExplanationSignals>();
        for (const row of store.rows()) {
          const base = baseMap.get(row.playerId);
          if (!base || base.baseValue === null) continue;
          const score = scores.get(row.playerId);
          const college = cfbdMap.get(normalizeCfbdName(row.fullName));
          const effScore = effMap.get(row.playerId) ?? null;
          const playerStats = playerStatsMap().get(row.playerId);
          const stackSynergyQbName =
            row.position !== "QB" && row.team ? (qbByTeam.get(row.team) ?? null) : null;
          const byeWeekCluster =
            delta > 0 && row.byeWeek != null && (byeWeekCounts.get(row.byeWeek) ?? 0) >= 3;
          out.set(row.playerId, {
            baseValue: base.baseValue,
            baseValueDivergence: base.divergence,
            pAvailAtNext: score?.pAvailAtNext ?? null,
            waitingBonus: score?.waitingBonus ?? 0,
            valueIfWaiting: score?.valueIfWaiting ?? null,
            tier: tiers.get(row.playerId) ?? null,
            lastInTier:
              !store.pickedPlayerIds().has(row.playerId) && leftInTier.get(tierKey(row)) === 1,
            expectedPick: expected.get(row.playerId)?.mean ?? null,
            currentPickNumber,
            age: row.age,
            position: row.position,
            positionRunCount: recentPositions[row.position] ?? 0,
            positionRunWindow: POSITION_RUN_WINDOW,
            needMultiplier: needMap.get(row.playerId) ?? 1.0,
            draftMode: store.draftMode(),
            nflRound: picksMap.get(row.playerId)?.round ?? null,
            effScore,
            effDisplayStats:
              effScore !== null
                ? {
                    wopr: playerStats?.wopr,
                    cpoe: ngsStatsMap().get(row.playerId)?.cpoe,
                    weightedOpportunity: ffOppMap().get(row.playerId)?.weighted_opportunity,
                    yprr: pfrStatsMap().get(row.playerId)?.yprr,
                  }
                : null,
            breakoutAge: college?.breakoutAge ?? null,
            ras: college?.ras ?? null,
            stackSynergyQbName,
            byeWeekCluster,
            trendingAdds: trendingMap.get(row.playerId) ?? null,
            injuryStatus: row.injuryStatus,
          });
        }
        return out;
      });

      const wcsExplanationByPlayer = computed((): Map<string, string> => {
        const out = new Map<string, string>();
        for (const [playerId, signals] of wcsSignalsByPlayer()) {
          const explanation = generateExplanation(signals);
          if (explanation) out.set(playerId, explanation);
        }
        return out;
      });

      // MC tie-break: when the top-3 WCS scores are within 2 pts, simulate 1 000
      // drafts to estimate each player's P(still on board at userNextPick).
      // Also include the currently selected detail player so the drawer can show
      // MC Survival even when tie-break mode is not active.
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
            ? [{ playerId: r.playerId, ...pick, hazardFactor: hazardFactors()[r.position] ?? 1 }]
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
          : `${req.pickNumbers.join("-")}:${[...req.targetPlayerIds].sort().join(",")}`;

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
        /** True while the ranking order stands in for a missing ADP list (REQ-SRC-04). */
        adpFromRanking: computed(() => store.rows().length > 0 && preparedBoard().adpFromRanking),
        needMultiplierByPlayer,
        effScoreByPlayer,
        schemeFitByPlayer,
        rookieScoreByPlayer,
        weightedCompositeByPlayer,
        wcsSignalsByPlayer,
        wcsExplanationByPlayer,
        mcConfidenceByPlayer,
        playerStatsMap,
        pfrStatsMap,
        ngsStatsMap,
        ffOppMap,
        nflverseGsisIdByName,
        /**
         * Player rows with WCS-pipeline fields back-filled. Drives the
         * weighted-composite sort and any UI surface that needs the new signals.
         */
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
              landingVacatedTargetPct: null,
            };
          });
        }),
      };
    },
  ),

  // Second withComputed block — can access userRosterId and userNextPickNumber from the first block.
  withComputed((store, appStore = inject(AppStore)) => ({
    /**
     * Positional need entries derived from League roster_positions config (REQ-PN-01 to REQ-PN-08).
     */
    positionalNeeds: computed((): PositionalNeedEntry[] => {
      const league = appStore.selectedLeague();
      const rosterPositions = league?.roster_positions ?? [];
      const { configuredByPos, filledByPos } = buildRosterFillInfo(
        rosterPositions,
        store.picks(),
        store.userRosterId(),
        store.rows(),
        store.existingRosterPlayerIds(),
      );

      return computeStarterSlotNeeds(configuredByPos, filledByPos);
    }),

    /**
     * All player rows (including drafted) sorted by the active sortSource.
     * Filtered by searchQuery and neededPositionsOnly when active.
     * Drafted players carry isDrafted=true and availability risk info for display.
     * REQ-PL-01, REQ-PL-02, REQ-PL-05, REQ-PL-06, REQ-SN-01 to REQ-SN-07, REQ-PL-11.
     */
    allPlayerRows: computed((): DraftPlayerDisplayRow[] => {
      const sortSrc = store.sortSource();
      const selected = new Set(store.selectedPositions());
      const picked = new Set(
        store
          .picks()
          .filter((pick) => !!pick.player_id)
          .map((pick) => pick.player_id),
      );
      const query = store.searchQuery().toLowerCase().trim();
      const neededOnly = store.neededPositionsOnly();

      // Compute needed positions when filter is active
      const neededPositions = new Set<string>();
      const smart = store.smartNeeds();
      if (neededOnly && smart.active) {
        // Smart mode: bottom-half positions; never empty — fall back to the weakest.
        for (const need of smart.needs) if (need.isNeed) neededPositions.add(need.position);
        if (neededPositions.size === 0 && smart.needs[0]) {
          neededPositions.add(smart.needs[0].position);
        }
      } else if (neededOnly) {
        const league = appStore.selectedLeague();
        const rosterPositions = league?.roster_positions ?? [];
        const { configuredByPos, filledByPos } = buildRosterFillInfo(
          rosterPositions,
          store.picks(),
          store.userRosterId(),
          store.rows(),
          store.existingRosterPlayerIds(),
        );
        const needs = positionStarterNeeds(configuredByPos, filledByPos);
        for (const pos of DEFAULT_POSITIONS) if (needs[pos].open > 0) neededPositions.add(pos);
      }

      const goingSoonThreshold = store.nextPickNumber() + 2; // within the next 3 picks
      const { expected } = store.preparedBoard();

      return [...store.enrichedRows()]
        .filter((row) => selected.has(row.position))
        .filter((row) => !store.rookiesOnly() || row.rookie)
        .filter((row) => !neededOnly || neededPositions.has(row.position))
        .filter((row) => !query || row.fullName.toLowerCase().includes(query))
        .sort((a, b) => sortBySortSource(a, b, sortSrc))
        .map((row) => {
          const isDrafted = picked.has(row.playerId);
          const availabilityRisk = isDrafted ? "gone" : riskLabel(row.pAvailAtNext);
          const expectedPick = expected.get(row.playerId)?.mean ?? null;
          const isGoingSoon =
            !isDrafted && expectedPick !== null && expectedPick <= goingSoonThreshold;
          return { ...row, isDrafted, availabilityRisk, isGoingSoon };
        });
    }),

    /**
     * Board tiers for the player list (REQ-BT-01 to REQ-BT-06), over undrafted rows of
     * the active pool in display order. Tier 1 is always the first undrafted row and
     * tiers never go back up. The draft score sort shows the ranking tiers; rank sorts
     * show tiers calculated from the consensus value.
     * Sorts that are not value orders (ADP delta, value gap) and the legacy
     * tier sorts return an empty map (callers fall back to their own labels).
     */
    boardTierByPlayer: computed((): Map<string, BoardTierInfo> => {
      const src = store.sortSource();
      // The ranking tiers head the ranking (REQ-TF-05); my tiers head every sort (REQ-MR-13).
      if (src === "weightedComposite" || store.myRanking()) {
        const selected = new Set(store.selectedPositions());
        const picked = store.pickedPlayerIds();
        const pool = store
          .enrichedRows()
          .filter((row) => selected.has(row.position))
          .filter((row) => !store.rookiesOnly() || row.rookie)
          .filter((row) => !picked.has(row.playerId))
          .sort((a, b) => sortBySortSource(a, b, src));
        return headingTiers(pool, store.preparedBoard().tiers);
      }
      if (
        src === "adpDelta" ||
        src === "valueGap" ||
        src === "combinedTier" ||
        src === "combinedPositionalTier"
      ) {
        return new Map();
      }
      // Active pool: position + rookie filters, undrafted. Search and "Needs only"
      // are view filters and must not renumber tiers.
      const selected = new Set(store.selectedPositions());
      const picked = store.pickedPlayerIds();
      const pool = store
        .enrichedRows()
        .filter((row) => selected.has(row.position))
        .filter((row) => !store.rookiesOnly() || row.rookie)
        .filter((row) => !picked.has(row.playerId))
        .sort((a, b) => sortBySortSource(a, b, src));
      return computeBoardTiers(
        pool.map((row) => ({
          playerId: row.playerId,
          position: row.position,
          score: row.baseValue,
        })),
      );
    }),

    availableRows: computed(() => {
      const tierSrc = store.tierSource();
      const valueSrc = store.valueSource();
      const selected = new Set(store.selectedPositions());
      const picked = new Set(
        store
          .picks()
          .filter((pick) => !!pick.player_id)
          .map((pick) => pick.player_id),
      );

      return store
        .enrichedRows()
        .filter((row) => selected.has(row.position))
        .filter((row) => !store.rookiesOnly() || row.rookie)
        .filter((row) => !picked.has(row.playerId))
        .sort((a, b) => {
          const aTier = resolveDraftTier(a, tierSrc);
          const bTier = resolveDraftTier(b, tierSrc);
          if (aTier !== bTier) return aTier - bTier;

          const aRank =
            valueSrc === "ktcValue"
              ? (a.ktcRank ?? Number.MAX_SAFE_INTEGER)
              : (a.averageRank ?? a.ktcRank ?? Number.MAX_SAFE_INTEGER);
          const bRank =
            valueSrc === "ktcValue"
              ? (b.ktcRank ?? Number.MAX_SAFE_INTEGER)
              : (b.averageRank ?? b.ktcRank ?? Number.MAX_SAFE_INTEGER);
          if (aRank !== bRank) return aRank - bRank;
          return a.sleeperRank - b.sleeperRank;
        });
    }),

    /**
     * The best undrafted players in the order of the main list (REQ-BA-09), "avoid"
     * players last (REQ-MR-14). Position filters do not apply.
     */
    recommendations: computed((): DraftPlayerRow[] => {
      const byId = new Map(store.enrichedRows().map((r) => [r.playerId, r]));
      const avoidIds = store.myRanking()?.avoidIds;
      const ranked = store
        .rankedAvailable()
        .filter((row) => !store.rookiesOnly() || row.rookie)
        .map((row) => byId.get(row.playerId) ?? row);
      const ordered = avoidIds ? avoidLast(ranked, (r) => avoidIds.has(r.playerId)) : ranked;
      return ordered.slice(0, RECOMMENDATION_COUNT);
    }),

    starredRows: computed(() => {
      const stars = new Set(store.starredPlayerIds());
      const selected = new Set(store.selectedPositions());
      const picked = new Set(
        store
          .picks()
          .filter((pick) => !!pick.player_id)
          .map((pick) => pick.player_id),
      );

      return store
        .enrichedRows()
        .filter((row) => selected.has(row.position))
        .filter((row) => !store.rookiesOnly() || row.rookie)
        .filter((row) => !picked.has(row.playerId))
        .filter((row) => stars.has(row.playerId))
        .sort((a, b) => {
          const aRank = a.ktcRank ?? Number.MAX_SAFE_INTEGER;
          const bRank = b.ktcRank ?? Number.MAX_SAFE_INTEGER;
          if (aRank !== bRank) return aRank - bRank;
          return a.sleeperRank - b.sleeperRank;
        });
    }),

    /**
     * My roster picks — picks belonging to the current user's team (REQ-SM-04).
     */
    myRosterPicks: computed(() => {
      const rosterId = store.userRosterId();
      if (rosterId === null) return [];

      return store
        .picks()
        .filter((pick) => pick.roster_id === rosterId && !!pick.player_id)
        .sort((a, b) => a.pick_no - b.pick_no);
    }),

    /**
     * My roster player rows — enriched rows for the user's drafted players (REQ-SM-04 to REQ-SM-06).
     */
    myRosterRows: computed((): DraftPlayerRow[] => {
      const rosterId = store.userRosterId();
      if (rosterId === null) return [];

      const myPickIds = new Set(
        store
          .picks()
          .filter((pick) => pick.roster_id === rosterId && !!pick.player_id)
          .map((pick) => pick.player_id),
      );

      return store.enrichedRows().filter((row) => myPickIds.has(row.playerId));
    }),

    pickBoard: computed(() => [...store.picks()].sort((a, b) => a.pick_no - b.pick_no)),
    recentPicks: computed(() =>
      [...store.picks()].sort((a, b) => b.pick_no - a.pick_no).slice(0, 10),
    ),

    /**
     * Best available player per position: the main list's top player at each one
     * (REQ-BA-02 to REQ-BA-08), "avoid" players only when nobody else is left.
     * Positions are ordered by need (REQ-BA-07).
     */
    bestAvailableByPosition: computed((): BestAvailableEntry[] => {
      const selected = store.selectedPositions();
      const byId = new Map(store.enrichedRows().map((r) => [r.playerId, r]));
      const avoidIds = store.myRanking()?.avoidIds;
      const ranked = store.rankedAvailable().filter((row) => !store.rookiesOnly() || row.rookie);
      const ordered = avoidIds ? avoidLast(ranked, (r) => avoidIds.has(r.playerId)) : ranked;

      const { configuredByPos, filledByPos } = buildRosterFillInfo(
        appStore.selectedLeague()?.roster_positions ?? [],
        store.picks(),
        store.userRosterId(),
        store.rows(),
        store.existingRosterPlayerIds(),
      );
      const needs = positionStarterNeeds(configuredByPos, filledByPos);
      // Smart mode orders by league-relative weakness (weakest first).
      const smart = store.smartNeeds();
      const weaknessByPos = new Map(smart.needs.map((n) => [n.position as string, n.rankFraction]));
      const urgency = (pos: DraftPositionFilter): number =>
        smart.active ? (weaknessByPos.get(pos) ?? 0) : needs[pos].open;

      return BEST_AVAILABLE_POSITIONS.filter((pos) => selected.includes(pos))
        .sort((a, b) => urgency(b) - urgency(a))
        .map((position) => {
          const best = ordered.find((r) => r.position === position);
          const player = best ? (byId.get(best.playerId) ?? null) : null;
          return {
            position,
            player,
            availabilityRisk: riskLabel(player?.pAvailAtNext ?? null),
          };
        });
    }),
  })),
  withMethods(
    (
      store,
      appStore = inject(AppStore),
      sleeper = inject(SleeperService),
      storage = inject(StorageService),
      playerNorm = inject(PlayerNormalizationService),
    ) => {
      let pollHandle: ReturnType<typeof setInterval> | null = null;
      let refreshInFlight = false;

      const selectedDraftStorageKey = (leagueId: string): string =>
        `draftAssistant.selectedDraft.${leagueId}`;
      const starStorageKey = (leagueId: string): string => `draftAssistant.draftStars.${leagueId}`;
      const sortSourceStorageKey = (leagueId: string): string =>
        `draftAssistant.sortSource.${leagueId}`;
      const positionsStorageKey = (leagueId: string): string =>
        `draftAssistant.positions.${leagueId}`;
      let modeRequest = 0;

      /** The mode for a draft: the user's choice for this draft, else what the draft is (REQ-DM-01). */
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

      const stopPolling = (): void => {
        if (pollHandle !== null) {
          clearInterval(pollHandle);
          pollHandle = null;
        }
      };

      const getPollingInterval = (status: string | null): number | null => {
        if (!status) {
          return null;
        }

        const normalizedStatus = status.toLowerCase().trim();
        if (normalizedStatus === "drafting") {
          return 1000;
        }
        if (
          normalizedStatus === "pre_draft" ||
          normalizedStatus === "scheduled" ||
          normalizedStatus === "paused"
        ) {
          return 5000;
        }

        return null;
      };

      const maybeStartPolling = (): void => {
        const selectedDraftId = store.selectedDraftId();
        const status = store.draftStatus();
        const interval = getPollingInterval(status);

        if (!selectedDraftId || interval === null) {
          stopPolling();
          return;
        }

        if (pollHandle !== null) {
          return;
        }

        pollHandle = setInterval(() => {
          void refreshDraft();
        }, interval);
      };

      const mapRosterDisplayNames = (
        rosters: LeagueRoster[],
        users: LeagueUser[],
      ): Record<string, string> => {
        const usersById = toMapById(users, "user_id");

        return rosters.reduce<Record<string, string>>((acc, roster) => {
          const ownerId = roster.owner_id ?? "";
          const user = ownerId ? usersById[ownerId] : undefined;
          acc[String(roster.roster_id)] = user?.display_name ?? `Roster ${roster.roster_id}`;
          return acc;
        }, {});
      };

      const normalizePicks = (
        draft: SleeperDraft,
        picks: SleeperDraftPick[],
      ): SleeperDraftPick[] => {
        const slotMap = draft.slot_to_roster_id ?? {};

        return picks
          .filter((pick) => !!pick.player_id)
          .map((pick) => {
            const slot = pick.draft_slot ?? null;
            const mappedRosterId = slot !== null ? slotMap[String(slot)] : undefined;
            const rosterId = pick.roster_id ?? mappedRosterId ?? null;
            return {
              ...pick,
              roster_id: rosterId,
            };
          })
          .sort((a, b) => a.pick_no - b.pick_no);
      };

      const chooseDraftId = (leagueId: string, drafts: SleeperDraft[]): string | null => {
        const savedDraftId = storage.getRawItem(selectedDraftStorageKey(leagueId));

        if (savedDraftId && drafts.some((draft) => draft.draft_id === savedDraftId)) {
          return savedDraftId;
        }

        const drafting = drafts.find((draft) => draft.status === "drafting");
        if (drafting) {
          return drafting.draft_id;
        }

        const sorted = [...drafts].sort((a, b) => (b.start_time ?? 0) - (a.start_time ?? 0));
        return sorted[0]?.draft_id ?? null;
      };

      const upsertDraft = (drafts: SleeperDraft[], draft: SleeperDraft): SleeperDraft[] => {
        const hasDraft = drafts.some((existing) => existing.draft_id === draft.draft_id);
        if (!hasDraft) {
          return [draft, ...drafts];
        }

        return drafts.map((existing) => (existing.draft_id === draft.draft_id ? draft : existing));
      };

      const loadStarredPlayerIds = (leagueId: string | null): string[] => {
        if (!leagueId) {
          return [];
        }

        const parsed = storage.getItem<string[]>(starStorageKey(leagueId));
        return Array.isArray(parsed) ? parsed : [];
      };

      const loadSortSource = (leagueId: string | null): DraftSortSource => {
        if (!leagueId) return "weightedComposite";
        const saved = storage.getRawItem(sortSourceStorageKey(leagueId));
        const valid: DraftSortSource[] = [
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
        return valid.includes(saved as DraftSortSource)
          ? (saved as DraftSortSource)
          : "weightedComposite";
      };

      const loadSavedPositions = (leagueId: string | null): DraftPositionFilter[] => {
        if (!leagueId) return DEFAULT_POSITIONS;
        const parsed = storage.getItem<DraftPositionFilter[]>(positionsStorageKey(leagueId));
        if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_POSITIONS;
        const valid = new Set<string>(DEFAULT_POSITIONS);
        const filtered = parsed.filter((p) => valid.has(p));
        return filtered.length > 0 ? filtered : DEFAULT_POSITIONS;
      };

      const loadDraftContext = async (
        draft: SleeperDraft,
        fallbackLeagueId: string | null,
        rookieHint: boolean,
      ): Promise<{
        draftMode: DraftMode;
        selectedLeagueId: string | null;
        rosterDisplayNames: Record<string, string>;
        rosterAvatarIds: Record<string, string | null>;
        playerNameMap: Record<string, string>;
        rows: DraftPlayerRow[];
        starredPlayerIds: string[];
        leagueRosters: TeamRoster[];
        existingRosterPlayerIds: string[];
      }> => {
        const selectedLeague = appStore.selectedLeague();
        const selectedLeagueId = draft.league_id || fallbackLeagueId;
        const season = draft.season ?? selectedLeague?.season ?? String(new Date().getFullYear());
        const league = selectedLeague?.league_id === selectedLeagueId ? selectedLeague : null;
        const draftMode = modeFor(draft, league, rookieHint);

        const [playersById, rows] = await Promise.all([
          firstValueFrom(sleeper.getAllPlayers()),
          loadRows(draft, league, draftMode, season),
        ]);

        const playerNameMap = Object.entries(playersById).reduce<Record<string, string>>(
          (acc, [id, player]) => {
            const firstName = player.first_name ?? "";
            const lastName = player.last_name ?? "";
            const fullName = player.full_name?.trim() || `${firstName} ${lastName}`.trim();
            if (fullName.length > 0) {
              acc[id] = fullName;
            }
            return acc;
          },
          {},
        );

        let rosterDisplayNames: Record<string, string> = {};
        let rosterAvatarIds: Record<string, string | null> = {};
        let leagueRosters: TeamRoster[] = [];
        let existingRosterPlayerIds: string[] = [];
        if (selectedLeagueId) {
          try {
            const [rosters, users] = await firstValueFrom(
              forkJoin([
                sleeper.getLeagueRosters(selectedLeagueId),
                sleeper.getLeagueUsers(selectedLeagueId),
              ]),
            );
            rosterDisplayNames = mapRosterDisplayNames(rosters, users);
            rosterAvatarIds = mapRosterAvatarIds(rosters, users);
            leagueRosters = toTeamRosters(rosters);
            const userId = appStore.user()?.user_id ?? null;
            existingRosterPlayerIds =
              (userId ? rosters.find((r) => r.owner_id === userId)?.players : null) ?? [];
          } catch {
            rosterDisplayNames = {};
            rosterAvatarIds = {};
          }
        }

        return {
          draftMode,
          selectedLeagueId,
          rosterDisplayNames,
          rosterAvatarIds,
          playerNameMap,
          rows,
          starredPlayerIds: loadStarredPlayerIds(selectedLeagueId),
          leagueRosters,
          existingRosterPlayerIds,
        };
      };

      /**
       * Detect tier drops after new picks are received (REQ-TD-01 to REQ-TD-07).
       * Returns alerts for each position whose last undrafted player of a tier was taken.
       * Deduplicates by (position, droppedTier) to handle multiple picks in one poll.
       */
      const detectTierDrops = (
        newPickedIds: Set<string>,
        prevPickedIds: Set<string>,
        rows: DraftPlayerRow[],
      ): TierDropAlert[] => {
        const newlyPickedIds = [...newPickedIds].filter((id) => !prevPickedIds.has(id));
        if (newlyPickedIds.length === 0) return [];

        // Overall ranking tier (REQ-TF-01), the same tiers that order the board.
        const { tiers } = store.preparedBoard();
        const tierOf = (row: DraftPlayerRow): number | null => tiers.get(row.playerId) ?? null;

        // Group remaining undrafted rows by position + tier
        const undraftedByPosTier = new Map<string, DraftPlayerRow[]>();
        for (const row of rows) {
          if (newPickedIds.has(row.playerId)) continue;
          const tier = tierOf(row);
          if (tier === null) continue;
          const key = `${row.position}:${tier}`;
          const existing = undraftedByPosTier.get(key) ?? [];
          existing.push(row);
          undraftedByPosTier.set(key, existing);
        }

        // Deduplicate: only one alert per (position, droppedTier) per refresh
        const seen = new Set<string>();
        const alerts: TierDropAlert[] = [];

        for (const newlyPickedId of newlyPickedIds) {
          const draftedRow = rows.find((r) => r.playerId === newlyPickedId);
          if (!draftedRow) continue;
          const tier = tierOf(draftedRow);
          if (tier === null) continue;
          const key = `${draftedRow.position}:${tier}`;
          if (seen.has(key)) continue;

          const remaining = undraftedByPosTier.get(key) ?? [];

          // If nobody at the position remains in this tier → tier drop
          if (remaining.length === 0) {
            seen.add(key);
            // Find the next available tier for this position
            const undraftedSamePosRows = rows
              .filter(
                (r) =>
                  r.position === draftedRow.position &&
                  !newPickedIds.has(r.playerId) &&
                  tierOf(r) !== null,
              )
              .sort((a, b) => tierOf(a)! - tierOf(b)!);
            const nextTier = undraftedSamePosRows[0] ? tierOf(undraftedSamePosRows[0]) : null;

            alerts.push({
              id: generateAlertId(draftedRow.position, tier),
              position: draftedRow.position as DraftPositionFilter,
              droppedTier: tier,
              nextTier,
              createdAt: Date.now(),
            });
          }
        }

        return alerts;
      };

      const refreshDraft = async (): Promise<void> => {
        if (refreshInFlight) {
          return;
        }

        const selectedDraftId = store.selectedDraftId();
        if (!selectedDraftId) {
          return;
        }

        refreshInFlight = true;
        try {
          const prevPickedIds = new Set(
            store
              .picks()
              .filter((pick) => !!pick.player_id)
              .map((pick) => pick.player_id),
          );

          const [draft, picks, tradedPicks] = await firstValueFrom(
            forkJoin([
              sleeper.getDraft(selectedDraftId),
              sleeper.getDraftPicks(selectedDraftId),
              sleeper.getTradedDraftPicks(selectedDraftId).pipe(catchError(() => of([]))),
            ]),
          );

          const normalizedPicks = normalizePicks(draft, picks);
          const newPickedIds = new Set(
            normalizedPicks.map((p) => p.player_id).filter((id): id is string => !!id),
          );
          const newAlerts = detectTierDrops(newPickedIds, prevPickedIds, store.rows());

          patchState(store, {
            draftStatus: draft.status ?? null,
            drafts: upsertDraft(store.drafts(), draft),
            picks: normalizedPicks,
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
          maybeStartPolling();
        }
      };

      const loadForLeague = async (leagueId: string, season: string): Promise<void> => {
        patchState(store, {
          loading: true,
          error: null,
          staleData: false,
          selectedLeagueId: leagueId,
          picks: [],
          tradedPicks: [],
        });

        try {
          const league = appStore.selectedLeague();
          const [rosters, users, drafts] = await Promise.all([
            firstValueFrom(sleeper.getLeagueRosters(leagueId)),
            firstValueFrom(sleeper.getLeagueUsers(leagueId)),
            firstValueFrom(sleeper.getLeagueDrafts(leagueId)),
          ]);

          const rosterDisplayNames = mapRosterDisplayNames(rosters, users);
          const rosterAvatarIds = mapRosterAvatarIds(rosters, users);
          const userId = appStore.user()?.user_id ?? null;
          const userRoster = userId ? (rosters.find((r) => r.owner_id === userId) ?? null) : null;
          const existingRosterPlayerIds = userRoster?.players ?? [];
          const selectedDraftId = chooseDraftId(leagueId, drafts);

          let selectedDraft: SleeperDraft | null = null;
          let picks: SleeperDraftPick[] = [];
          let tradedPicks: SleeperTradedPick[] = [];
          let nextDrafts = drafts;
          if (selectedDraftId) {
            const [draftDetail, draftPicks, draftTradedPicks] = await firstValueFrom(
              forkJoin([
                sleeper.getDraft(selectedDraftId),
                sleeper.getDraftPicks(selectedDraftId),
                sleeper.getTradedDraftPicks(selectedDraftId).pipe(catchError(() => of([]))),
              ]),
            );
            selectedDraft = draftDetail;
            nextDrafts = upsertDraft(drafts, draftDetail);
            picks = normalizePicks(draftDetail, draftPicks);
            tradedPicks = draftTradedPicks;
          }

          const isRookieDraft = selectedDraft ? isSleeperRookieDraft(selectedDraft) : false;
          const draftMode = modeFor(selectedDraft, league);
          const rows = await loadRows(selectedDraft, league, draftMode, season);

          const starredPlayerIds = (() => {
            const parsed = storage.getItem<string[]>(starStorageKey(leagueId));
            return Array.isArray(parsed) ? parsed : [];
          })();

          patchState(store, {
            loading: false,
            selectedLeagueId: leagueId,
            draftSource: selectedDraftId ? "league" : store.draftSource(),
            drafts: nextDrafts,
            selectedDraftId,
            draftStatus: selectedDraft?.status ?? null,
            rosterDisplayNames,
            rosterAvatarIds,
            rows,
            picks,
            tradedPicks,
            draftMode,
            rookiesOnly: isRookieDraft,
            starredPlayerIds,
            sortSource: loadSortSource(leagueId),
            selectedPositions: loadSavedPositions(leagueId),
            lastUpdatedAt: Date.now(),
            existingRosterPlayerIds,
            leagueRosters: toTeamRosters(rosters),
          });

          if (selectedDraftId) {
            storage.setRawItem(selectedDraftStorageKey(leagueId), selectedDraftId);
          }
        } catch (error: unknown) {
          patchState(store, {
            loading: false,
            error: toErrorMessage(error, "Failed to load draft data."),
          });
        } finally {
          maybeStartPolling();
        }
      };

      const resetForNoLeague = (): void => {
        stopPolling();
        patchState(store, {
          loading: false,
          error: null,
          staleData: false,
          selectedLeagueId: null,
          draftSource: null,
          drafts: [],
          selectedDraftId: null,
          draftStatus: null,
          rosterDisplayNames: {},
          rosterAvatarIds: {},
          picks: [],
          tradedPicks: [],
          rows: [],
          starredPlayerIds: [],
          lastUpdatedAt: null,
          existingRosterPlayerIds: [],
          leagueRosters: [],
        });
      };

      return {
        async loadForSelectedLeague(): Promise<void> {
          const selectedLeague = appStore.selectedLeague();
          if (!selectedLeague) {
            resetForNoLeague();
            return;
          }

          await loadForLeague(selectedLeague.league_id, selectedLeague.season);
        },
        async selectDraft(draftId: string, options?: SelectDraftOptions): Promise<void> {
          const fallbackLeagueId =
            store.selectedLeagueId() ?? appStore.selectedLeague()?.league_id ?? null;

          patchState(store, {
            selectedDraftId: draftId,
            loading: true,
            error: null,
          });

          try {
            const [draft, picks, tradedPicks] = await firstValueFrom(
              forkJoin([
                sleeper.getDraft(draftId),
                sleeper.getDraftPicks(draftId),
                sleeper.getTradedDraftPicks(draftId).pipe(catchError(() => of([]))),
              ]),
            );
            const context = await loadDraftContext(
              draft,
              fallbackLeagueId,
              options?.rookieHint === true,
            );

            const nextDrafts = upsertDraft(store.drafts(), draft);

            patchState(store, {
              loading: false,
              selectedLeagueId: context.selectedLeagueId,
              draftSource: options?.source ?? store.draftSource() ?? "league",
              rosterDisplayNames: context.rosterDisplayNames,
              rosterAvatarIds: context.rosterAvatarIds,
              playerNameMap: context.playerNameMap,
              rows: context.rows,
              drafts: nextDrafts,
              draftStatus: draft.status ?? null,
              picks: normalizePicks(draft, picks),
              tradedPicks,
              draftMode: context.draftMode,
              rookiesOnly: options?.rookieHint === true ? true : isSleeperRookieDraft(draft),
              starredPlayerIds: context.starredPlayerIds,
              leagueRosters: context.leagueRosters,
              existingRosterPlayerIds: context.existingRosterPlayerIds,
              staleData: false,
              lastUpdatedAt: Date.now(),
            });

            if (context.selectedLeagueId) {
              storage.setRawItem(selectedDraftStorageKey(context.selectedLeagueId), draftId);
            }
          } catch (error: unknown) {
            patchState(store, {
              loading: false,
              error: toErrorMessage(error, "Failed to load draft details."),
            });
          } finally {
            maybeStartPolling();
          }
        },
        async refreshNow(): Promise<void> {
          await refreshDraft();
        },
        retry(): void {
          if (store.selectedDraftId()) {
            void refreshDraft();
            return;
          }

          void this.loadForSelectedLeague();
        },
        setDraftSource(source: DraftSourceMode): void {
          patchState(store, {
            draftSource: source,
            error: null,
          });
        },
        /**
         * Manual mode for the open draft (REQ-DM-03). The mode decides which values and
         * ADP are loaded, so mode and player rows change together.
         */
        async setDraftMode(draftMode: DraftMode): Promise<void> {
          const draft = store.selectedDraft();
          if (draft) storage.setRawItem(draftModeStorageKey(draft.draft_id), draftMode);
          const request = ++modeRequest;
          if (store.rows().length > 0) {
            const selected = appStore.selectedLeague();
            const league =
              selected && selected.league_id === store.selectedLeagueId() ? selected : null;
            const season = draft?.season ?? selected?.season ?? String(new Date().getFullYear());
            try {
              const rows = await loadRows(draft, league, draftMode, season);
              const stale =
                request !== modeRequest || store.selectedDraft()?.draft_id !== draft?.draft_id;
              if (!stale) patchState(store, { draftMode, rows });
            } catch (error: unknown) {
              patchState(store, { error: toErrorMessage(error, "Failed to load player data.") });
            }
            return;
          }
          patchState(store, { draftMode });
        },
        setTierSource(tierSource: TierSource): void {
          patchState(store, { tierSource });
        },
        setValueSource(valueSource: DraftValueSource): void {
          patchState(store, { valueSource });
        },
        togglePosition(position: DraftPositionFilter): void {
          const next = togglePositionFilter(store.selectedPositions(), position);
          patchState(store, { selectedPositions: next });
          const leagueId = store.selectedLeagueId();
          if (leagueId) storage.setItem(positionsStorageKey(leagueId), next);
        },
        setRookiesOnly(value: boolean): void {
          patchState(store, { rookiesOnly: value });
        },
        setSortSource(sortSource: DraftSortSource): void {
          patchState(store, { sortSource });
          const leagueId = store.selectedLeagueId();
          if (leagueId) storage.setRawItem(sortSourceStorageKey(leagueId), sortSource);
        },
        toggleStar(playerId: string): void {
          const current = store.starredPlayerIds();
          const next = current.includes(playerId)
            ? current.filter((id) => id !== playerId)
            : [...current, playerId];

          patchState(store, { starredPlayerIds: next });

          const leagueId = store.selectedLeagueId();
          if (!leagueId) {
            return;
          }

          storage.setItem(starStorageKey(leagueId), next);
        },
        /**
         * Clears all session-specific storage keys and resets the draft state.
         * Returns the app to the draft-source selection screen (REQ-SM-08).
         */
        resetSession(): void {
          stopPolling();
          const leagueId = store.selectedLeagueId();
          if (leagueId) {
            storage.removeItem(selectedDraftStorageKey(leagueId));
            storage.removeItem(starStorageKey(leagueId));
            storage.removeItem(sortSourceStorageKey(leagueId));
            storage.removeItem(positionsStorageKey(leagueId));
          }
          patchState(store, {
            loading: false,
            error: null,
            staleData: false,
            selectedDraftId: null,
            draftStatus: null,
            picks: [],
            tradedPicks: [],
            rows: [],
            starredPlayerIds: [],
            sortSource: "combinedTier",
            selectedPositions: DEFAULT_POSITIONS,
            lastUpdatedAt: null,
            searchQuery: "",
            neededPositionsOnly: false,
            tierDropAlerts: [],
          });
        },
        stopPolling(): void {
          stopPolling();
        },
        /** Update search query (REQ-SN-01 to REQ-SN-07). */
        setSearchQuery(query: string): void {
          patchState(store, { searchQuery: query });
        },
        /** Toggle "needed positions only" filter (REQ-PL-11). */
        toggleNeededPositionsOnly(): void {
          patchState(store, { neededPositionsOnly: !store.neededPositionsOnly() });
        },
        /** Dismiss a specific tier-drop alert by id (REQ-TD-03). */
        dismissTierAlert(id: string): void {
          patchState(store, {
            tierDropAlerts: store.tierDropAlerts().filter((a) => a.id !== id),
          });
        },
        /** Open the player detail drawer for the given Sleeper player ID; null closes it. */
        selectDetailPlayer(id: string | null): void {
          patchState(store, { selectedDetailPlayerId: id });
        },
      };
    },
  ),
  withHooks((store, appStore = inject(AppStore)) => {
    let previousLeagueId: string | null = null;
    const storeWithMethods = store as typeof store & {
      loadForSelectedLeague: () => Promise<void>;
      stopPolling: () => void;
    };

    return {
      onInit(): void {
        effect(() => {
          const leagueId = appStore.selectedLeague()?.league_id ?? null;
          if (leagueId === previousLeagueId) {
            return;
          }

          previousLeagueId = leagueId;
          void storeWithMethods.loadForSelectedLeague();
        });
      },
      onDestroy(): void {
        storeWithMethods.stopPolling();
      },
    };
  }),
);
