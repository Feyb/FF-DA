import { DOCUMENT } from "@angular/common";
import { computed, DestroyRef, effect, inject, untracked } from "@angular/core";
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from "@ngrx/signals";
import { catchError, firstValueFrom, of } from "rxjs";
import { EspnNewsService } from "../adapters/espn/espn-news.service";
import type { EspnNewsResponse, NewsItem } from "../adapters/espn/espn-news.models";
import { SleeperService } from "../adapters/sleeper/sleeper.service";
import { SLEEPER_TO_ESPN_TEAM_ID } from "../constants/espn-teams";
import type { SleeperCatalogPlayer } from "../models";
import type { TrendingEntry } from "../models/player-alert.model";
import { StorageService } from "../services/storage.service";
import { toErrorMessage } from "../utils/error.util";
import {
  buildEspnToSleeperMap,
  countRecentByPlayer,
  espnIdFor,
  isGameDay,
  isGameDayCheckDue,
  isPlayerRefreshDue,
  isRefreshDue,
  isRelevant,
  mapWithConcurrency,
  mergeNewsItems,
  NEWS_CONFIG,
  NewsTagHint,
  normalizeEspnArticle,
} from "../utils/news.util";
import { AppStore } from "./app.store";
import { NewsFollowStore } from "./news-follow.store";

export const NEWS_CACHE_KEY = "draftAssistant.news.cache";

interface StoredNewsCache {
  items: NewsItem[];
  lastRefreshAt: number | null;
  lastPlayerRefreshAt: number | null;
  lastSeenAt: number | null;
}

export type NewsStatus = "idle" | "loading" | "ready" | "error";

interface NewsState {
  items: NewsItem[];
  trendingAdds: TrendingEntry[];
  trendingDrops: TrendingEntry[];
  status: NewsStatus;
  error: string | null;
  lastRefreshAt: number | null;
  lastPlayerRefreshAt: number | null;
  /** Articles newer than this count as unread. */
  lastSeenAt: number | null;
  gameDay: boolean;
  gameDayCheckedAt: number | null;
  /** Ticks every minute so relative times / badge windows stay fresh. */
  now: number;
}

function readCache(raw: StoredNewsCache | null): StoredNewsCache | null {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.items)) return null;
  return raw;
}

/**
 * ESPN news + Sleeper trending for the followed players and teams.
 * Polls every 5 min on game days (tab visible only), otherwise once a day.
 */
export const NewsStore = signalStore(
  { providedIn: "root" },
  withState<NewsState>({
    items: [],
    trendingAdds: [],
    trendingDrops: [],
    status: "idle",
    error: null,
    lastRefreshAt: null,
    lastPlayerRefreshAt: null,
    lastSeenAt: null,
    gameDay: false,
    gameDayCheckedAt: null,
    now: Date.now(),
  }),
  withComputed((store, follow = inject(NewsFollowStore)) => {
    const relevantItems = computed(() => {
      const players = follow.followedPlayerIds();
      const teams = follow.followedTeams();
      return store.items().filter((i) => isRelevant(i, players, teams));
    });
    return {
      relevantItems,
      unreadCount: computed(() => {
        const seen = store.lastSeenAt();
        if (seen === null) return 0;
        return relevantItems().filter((i) => i.published > seen).length;
      }),
      recentCountByPlayer: computed(() => countRecentByPlayer(store.items(), store.now())),
    };
  }),
  withMethods(
    (
      store,
      espn = inject(EspnNewsService),
      sleeper = inject(SleeperService),
      storage = inject(StorageService),
      follow = inject(NewsFollowStore),
    ) => {
      let refreshing: Promise<void> | null = null;
      let pendingPlayers = false;

      const persist = (): void =>
        storage.setItem(NEWS_CACHE_KEY, {
          items: store.items(),
          lastRefreshAt: store.lastRefreshAt(),
          lastPlayerRefreshAt: store.lastPlayerRefreshAt(),
          lastSeenAt: store.lastSeenAt(),
        });

      const catalog = (): Promise<Record<string, SleeperCatalogPlayer>> =>
        firstValueFrom(
          sleeper
            .getAllPlayers()
            .pipe(catchError(() => of({} as Record<string, SleeperCatalogPlayer>))),
        );

      const fetchFeed = async (
        query: Parameters<EspnNewsService["getNews"]>[0],
        espnToSleeper: ReadonlyMap<string, string>,
        hint: NewsTagHint = {},
      ): Promise<NewsItem[]> => {
        const res: EspnNewsResponse = await firstValueFrom(espn.getNews(query));
        return (res.articles ?? [])
          .map((a) => normalizeEspnArticle(a, espnToSleeper, hint))
          .filter((i): i is NewsItem => i !== null);
      };

      const checkGameDay = async (force = false): Promise<void> => {
        const now = Date.now();
        if (!force && !isGameDayCheckDue(store.gameDayCheckedAt(), now)) return;
        const board = await firstValueFrom(espn.getScoreboard().pipe(catchError(() => of(null))));
        patchState(store, {
          gameDay: board ? isGameDay(board, now) : store.gameDay(),
          gameDayCheckedAt: now,
        });
      };

      const doRefresh = async (includePlayers: boolean): Promise<void> => {
        patchState(store, { status: "loading", error: null });
        try {
          const players = await catalog();
          const espnToSleeper = buildEspnToSleeperMap(players);
          const teamFeeds = [...follow.followedTeams()]
            .filter((t) => SLEEPER_TO_ESPN_TEAM_ID[t] !== undefined)
            .map((team) => ({ team, espnTeam: SLEEPER_TO_ESPN_TEAM_ID[team] }));
          const playerFeeds = includePlayers
            ? [...follow.followedPlayerIds()]
                .map((id) => ({ id, espnId: espnIdFor(players, id) }))
                .filter((p): p is { id: string; espnId: string } => p.espnId !== null)
            : [];

          const noTrending = of([] as TrendingEntry[]);
          const [general, adds, drops] = await Promise.all([
            fetchFeed({ limit: NEWS_CONFIG.generalLimit }, espnToSleeper),
            firstValueFrom(
              sleeper.getTrendingPlayers("add", 25).pipe(catchError(() => noTrending)),
            ),
            firstValueFrom(
              sleeper.getTrendingPlayers("drop", 25).pipe(catchError(() => noTrending)),
            ),
          ]);
          const teamResults = await mapWithConcurrency(teamFeeds, NEWS_CONFIG.concurrency, (t) =>
            fetchFeed({ team: t.espnTeam }, espnToSleeper, { team: t.team }),
          );
          const playerResults = await mapWithConcurrency(
            playerFeeds,
            NEWS_CONFIG.concurrency,
            (p) => fetchFeed({ athlete: p.espnId }, espnToSleeper, { playerId: p.id }),
          );

          const now = Date.now();
          const incoming = [general, ...teamResults, ...playerResults].flatMap((r) => r ?? []);
          patchState(store, {
            items: mergeNewsItems(store.items(), incoming, now),
            trendingAdds: adds,
            trendingDrops: drops,
            status: "ready",
            lastRefreshAt: now,
            lastPlayerRefreshAt: includePlayers ? now : store.lastPlayerRefreshAt(),
            lastSeenAt: store.lastSeenAt() ?? now,
            now,
          });
          persist();
        } catch (error: unknown) {
          patchState(store, {
            status: store.items().length > 0 ? "ready" : "error",
            error: toErrorMessage(error, "Couldn't load news from ESPN."),
          });
        }
      };

      /** Refresh now; concurrent calls share the run (a player refresh is queued). */
      const refresh = async (opts: { players?: boolean } = {}): Promise<void> => {
        if (refreshing) {
          if (opts.players) pendingPlayers = true;
          return refreshing;
        }
        const includePlayers =
          opts.players ??
          isPlayerRefreshDue(store.lastPlayerRefreshAt(), store.gameDay(), Date.now());
        refreshing = doRefresh(includePlayers).finally(() => {
          refreshing = null;
        });
        await refreshing;
        if (pendingPlayers) {
          pendingPlayers = false;
          await refresh({ players: true });
        }
      };

      return {
        refresh,

        restore(): void {
          const cached = readCache(storage.getItem<StoredNewsCache>(NEWS_CACHE_KEY));
          if (!cached) return;
          const now = Date.now();
          patchState(store, {
            items: mergeNewsItems(cached.items, [], now),
            lastRefreshAt: cached.lastRefreshAt ?? null,
            lastPlayerRefreshAt: cached.lastPlayerRefreshAt ?? null,
            lastSeenAt: cached.lastSeenAt ?? null,
            status: cached.items.length > 0 ? "ready" : "idle",
          });
        },

        /** Polling tick: re-check game day, then refresh if due. Skipped while hidden. */
        async tick(hidden: boolean): Promise<void> {
          patchState(store, { now: Date.now() });
          if (hidden) return;
          await checkGameDay();
          if (isRefreshDue(store.lastRefreshAt(), store.gameDay(), Date.now())) {
            await refresh();
          }
        },

        /** Fetch one player's ESPN feed (player news sheet). */
        async loadPlayer(playerId: string): Promise<void> {
          const players = await catalog();
          const espnId = espnIdFor(players, playerId);
          if (!espnId) return;
          try {
            const items = await fetchFeed({ athlete: espnId }, buildEspnToSleeperMap(players), {
              playerId,
            });
            patchState(store, { items: mergeNewsItems(store.items(), items, Date.now()) });
            persist();
          } catch {
            // keep cached items; the sheet shows what we have
          }
        },

        markAllSeen(): void {
          patchState(store, { lastSeenAt: Date.now() });
          persist();
        },

        itemsForPlayer(playerId: string): NewsItem[] {
          return store.items().filter((i) => i.playerIds.includes(playerId));
        },
      };
    },
  ),
  withHooks(
    (
      store,
      follow = inject(NewsFollowStore),
      appStore = inject(AppStore),
      document = inject(DOCUMENT),
      destroyRef = inject(DestroyRef),
    ) => ({
      onInit(): void {
        store.restore();
        const isHidden = (): boolean => document.visibilityState === "hidden";

        // Wait until the followed set is known (rosters loaded) before the first fetch.
        let baseline: string | null = null;
        let debounce: ReturnType<typeof setTimeout> | null = null;
        const tick = (): void => {
          if (baseline !== null) void store.tick(isHidden());
        };

        effect(() => {
          const status = follow.rosterStatus();
          const key = follow.followKey();
          const settled = !appStore.user() || status === "ready" || status === "error";
          if (!settled) return;
          untracked(() => {
            if (baseline === null) {
              baseline = key;
              tick();
              return;
            }
            if (key === baseline) return;
            // Followed set changed (star, switch, other user) → fetch new feeds soon.
            baseline = key;
            if (debounce) clearTimeout(debounce);
            debounce = setTimeout(() => void store.refresh({ players: true }), 1500);
          });
        });

        const timer = setInterval(tick, NEWS_CONFIG.tickMs);
        document.addEventListener("visibilitychange", tick);
        destroyRef.onDestroy(() => {
          clearInterval(timer);
          if (debounce) clearTimeout(debounce);
          document.removeEventListener("visibilitychange", tick);
        });
      },
    }),
  ),
);
