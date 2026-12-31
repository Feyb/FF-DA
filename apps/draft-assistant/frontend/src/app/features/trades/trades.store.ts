import { computed, effect, inject } from "@angular/core";
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from "@ngrx/signals";
import { Subscription, firstValueFrom } from "rxjs";
import { SleeperService } from "../../core/adapters/sleeper/sleeper.service";
import { League, LeagueRoster, LeagueUser, NflState } from "../../core/models";
import type {
  TradeAsset,
  TradeDirection,
  TradeSuggestion,
  TradeTeamInput,
  TradeValueKey,
} from "../../core/models/trade.models";
import { StorageService } from "../../core/services/storage.service";
import {
  isRedraftLeague,
  TradeValueMap,
  TradeValueService,
} from "../../core/services/trade-value.service";
import { AppStore } from "../../core/state/app.store";
import { toErrorMessage } from "../../core/utils/error.util";
import { TradeEngineService } from "./trade-engine.service";
import { buildLeagueRanks, selectTopOverall } from "./trade-engine.util";

const DIRECTION_STORAGE_PREFIX = "draftAssistant.tradeDirection.";

export interface TradePartnerOption {
  rosterId: number;
  name: string;
}

/** League data the Manual Trade Calculator needs (REQ-TC-*); null until loaded. */
export interface TradeCalcContext {
  rosterPositions: string[];
  fairnessKey: TradeValueKey;
  userRosterId: number;
  /** Every roster; partner directions inferred from standings (user's is overridden). */
  teams: TradeTeamInput[];
  /** Every valued player (for the "Any player" mode). */
  players: TradeAsset[];
  leagueRanks: Map<string, number>;
}

interface TradesState {
  loading: boolean;
  running: boolean;
  error: string | null;
  progress: { done: number; total: number };
  leagueId: string | null;
  leagueName: string;
  isRedraft: boolean;
  deadlinePassed: boolean;
  direction: TradeDirection;
  partnerFilter: number | null;
  partners: TradePartnerOption[];
  /** Top 5 per partner, sorted by score. */
  trades: TradeSuggestion[];
  hasUserRoster: boolean;
  calcContext: TradeCalcContext | null;
}

/** Top half of the standings → Contend, bottom half → Rebuild. */
export function directionFromStanding(rank: number | undefined, teamCount: number): TradeDirection {
  if (rank === undefined || teamCount <= 0) return "contend";
  return rank <= teamCount / 2 ? "contend" : "rebuild";
}

/** True when the league's trade-deadline week has passed this season. */
export function isTradeDeadlinePassed(league: League, nflState: NflState | null): boolean {
  const deadline = Number(league.settings?.["trade_deadline"] ?? 0);
  if (!nflState || !(deadline > 0) || deadline >= 99) return false;
  if (nflState.season !== league.season) return false;
  if (nflState.season_type === "post") return true;
  return nflState.season_type === "regular" && nflState.week > deadline;
}

export const TradesStore = signalStore(
  withState<TradesState>({
    loading: false,
    running: false,
    error: null,
    progress: { done: 0, total: 0 },
    leagueId: null,
    leagueName: "",
    isRedraft: false,
    deadlinePassed: false,
    direction: "contend",
    partnerFilter: null,
    partners: [],
    trades: [],
    hasUserRoster: true,
    calcContext: null,
  }),
  withComputed((store) => ({
    visibleTrades: computed(() => {
      const filter = store.partnerFilter();
      return filter === null
        ? selectTopOverall(store.trades())
        : store.trades().filter((t) => t.partnerRosterId === filter);
    }),
  })),
  withMethods(
    (
      store,
      appStore = inject(AppStore),
      sleeper = inject(SleeperService),
      valueService = inject(TradeValueService),
      engine = inject(TradeEngineService),
      storage = inject(StorageService),
    ) => {
      let league: League | null = null;
      let rosters: LeagueRoster[] = [];
      let usersById = new Map<string, LeagueUser>();
      let valueMap: TradeValueMap | null = null;
      let userRosterId: number | null = null;
      let engineSub: Subscription | null = null;

      const ownerName = (roster: LeagueRoster): string =>
        (roster.owner_id ? usersById.get(roster.owner_id)?.display_name : undefined) ??
        `Roster ${roster.roster_id}`;

      const toTeam = (roster: LeagueRoster, direction: TradeDirection): TradeTeamInput => {
        const assets = valueMap!.assets;
        const inactivePlayerIds = [...(roster.reserve ?? []), ...(roster.taxi ?? [])];
        const inactive = new Set(inactivePlayerIds);
        const players = (roster.players ?? [])
          .map((id) => assets.get(id))
          .filter((a): a is TradeAsset => !!a);
        const picks = [...assets.values()].filter(
          (a) => a.kind === "pick" && ownsPick(roster.roster_id, a),
        );
        return {
          rosterId: roster.roster_id,
          ownerName: ownerName(roster),
          assets: [...players, ...picks],
          inactivePlayerIds,
          otherActivePlayers: (roster.players ?? []).filter(
            (id) => !assets.has(id) && !inactive.has(id),
          ).length,
          direction,
        };
      };

      const ownsPick = (rosterId: number, asset: TradeAsset): boolean =>
        valueMap?.pickOwners.get(asset.id) === rosterId;

      const runEngine = (): void => {
        engineSub?.unsubscribe();
        if (!league || !valueMap || userRosterId === null) return;
        const userRoster = rosters.find((r) => r.roster_id === userRosterId);
        if (!userRoster) return;

        const redraft = store.isRedraft();
        const count = rosters.length;
        const user = toTeam(userRoster, redraft ? "contend" : store.direction());
        const partners = rosters
          .filter((r) => r.roster_id !== userRosterId)
          .map((r) =>
            toTeam(
              r,
              redraft
                ? "contend"
                : directionFromStanding(valueMap!.standings.get(r.roster_id), count),
            ),
          );

        patchState(store, {
          running: true,
          trades: [],
          progress: { done: 0, total: partners.length },
        });
        engineSub = engine
          .run({
            user,
            partners,
            rosterPositions: league.roster_positions ?? [],
            fairnessKey: redraft ? "redraftValue" : "dynastyValue",
          })
          .subscribe({
            next: (msg) => {
              if (msg.type === "progress") {
                patchState(store, { progress: { done: msg.done, total: msg.total } });
              } else {
                patchState(store, { trades: msg.trades, running: false });
              }
            },
            error: (err: unknown) =>
              patchState(store, {
                running: false,
                error: toErrorMessage(err, "Trade generation failed."),
              }),
          });
      };

      const reset = (): void => {
        engineSub?.unsubscribe();
        league = null;
        rosters = [];
        valueMap = null;
        userRosterId = null;
        patchState(store, {
          loading: false,
          running: false,
          error: null,
          leagueId: null,
          leagueName: "",
          partners: [],
          trades: [],
          partnerFilter: null,
          deadlinePassed: false,
          hasUserRoster: true,
          calcContext: null,
        });
      };

      const load = async (): Promise<void> => {
        const selected = appStore.selectedLeague();
        if (!selected) {
          reset();
          return;
        }
        engineSub?.unsubscribe();
        patchState(store, {
          loading: true,
          running: false,
          error: null,
          trades: [],
          partnerFilter: null,
          calcContext: null,
          leagueId: selected.league_id,
          leagueName: selected.name,
          isRedraft: isRedraftLeague(selected),
        });

        try {
          const [leagueRosters, users, tradedPicks, nflState] = await Promise.all([
            firstValueFrom(sleeper.getLeagueRosters(selected.league_id)),
            firstValueFrom(sleeper.getLeagueUsers(selected.league_id)),
            firstValueFrom(sleeper.getLeagueTradedPicks(selected.league_id)).catch(() => []),
            firstValueFrom(sleeper.getNflState()).catch(() => null),
          ]);
          league = selected;
          rosters = leagueRosters;
          usersById = new Map(users.map((u) => [u.user_id, u]));
          valueMap = await valueService.buildValueMap({
            league: selected,
            rosters,
            tradedPicks,
          });

          const user = appStore.user();
          const userRoster = user ? rosters.find((r) => r.owner_id === user.user_id) : undefined;
          userRosterId = userRoster?.roster_id ?? null;

          const saved = storage.getItem<TradeDirection>(
            DIRECTION_STORAGE_PREFIX + selected.league_id,
          );
          const defaultDirection = userRoster
            ? directionFromStanding(valueMap.standings.get(userRoster.roster_id), rosters.length)
            : "contend";

          const redraft = isRedraftLeague(selected);
          const fairnessKey: TradeValueKey = redraft ? "redraftValue" : "dynastyValue";
          const teams = rosters.map((r) =>
            toTeam(
              r,
              redraft
                ? "contend"
                : directionFromStanding(valueMap!.standings.get(r.roster_id), rosters.length),
            ),
          );

          patchState(store, {
            loading: false,
            hasUserRoster: !!userRoster,
            calcContext: userRoster
              ? {
                  rosterPositions: selected.roster_positions ?? [],
                  fairnessKey,
                  userRosterId: userRoster.roster_id,
                  teams,
                  players: [...valueMap.assets.values()].filter((a) => a.kind === "player"),
                  leagueRanks: buildLeagueRanks(teams, fairnessKey),
                }
              : null,
            deadlinePassed: isTradeDeadlinePassed(selected, nflState),
            direction: saved === "contend" || saved === "rebuild" ? saved : defaultDirection,
            partners: rosters
              .filter((r) => r.roster_id !== userRosterId)
              .map((r) => ({ rosterId: r.roster_id, name: ownerName(r) }))
              .sort((a, b) => a.name.localeCompare(b.name)),
          });

          runEngine();
        } catch (error: unknown) {
          patchState(store, {
            loading: false,
            error: toErrorMessage(error, "Failed to load trade data."),
          });
        }
      };

      return {
        load,
        retry(): void {
          void load();
        },
        setDirection(direction: TradeDirection): void {
          if (direction === store.direction()) return;
          patchState(store, { direction });
          const leagueId = store.leagueId();
          if (leagueId) storage.setItem(DIRECTION_STORAGE_PREFIX + leagueId, direction);
          runEngine();
        },
        setPartnerFilter(rosterId: number | null): void {
          patchState(store, { partnerFilter: rosterId });
        },
        destroy(): void {
          engineSub?.unsubscribe();
        },
      };
    },
  ),
  withHooks((store, appStore = inject(AppStore)) => {
    let previousLeagueId: string | null | undefined;
    return {
      onInit(): void {
        effect(() => {
          const leagueId = appStore.selectedLeague()?.league_id ?? null;
          if (leagueId === previousLeagueId) return;
          previousLeagueId = leagueId;
          void store.load();
        });
      },
      onDestroy(): void {
        store.destroy();
      },
    };
  }),
);
