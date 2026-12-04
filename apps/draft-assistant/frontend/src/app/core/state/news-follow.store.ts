import { computed, effect, inject, untracked } from "@angular/core";
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from "@ngrx/signals";
import { catchError, firstValueFrom, of } from "rxjs";
import { SleeperService } from "../adapters/sleeper/sleeper.service";
import { League, LeagueRoster } from "../models";
import { StorageService } from "../services/storage.service";
import { toErrorMessage } from "../utils/error.util";
import { AutoFollowEntry, buildAutoFollow, resolveFollowedPlayerIds } from "../utils/news.util";
import { AppStore } from "./app.store";

export const NEWS_EXCLUDED_KEY = "draftAssistant.news.excluded";
export const NEWS_FOLLOWS_KEY = "draftAssistant.news.follows";

interface StoredFollows {
  players: string[];
  teams: string[];
}

export type FollowRosterStatus = "idle" | "loading" | "ready" | "error";

interface NewsFollowState {
  auto: AutoFollowEntry[];
  leagues: { id: string; name: string }[];
  rosterStatus: FollowRosterStatus;
  rosterError: string | null;
  excluded: string[];
  starredPlayers: string[];
  starredTeams: string[];
}

const stringArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

/**
 * What the News feed follows: the user's rostered players across all leagues
 * of the current season (auto), minus switched-off players, plus starred
 * players and NFL teams. Root-provided (News page, nav badge, player cards).
 */
export const NewsFollowStore = signalStore(
  { providedIn: "root" },
  withState<NewsFollowState>({
    auto: [],
    leagues: [],
    rosterStatus: "idle",
    rosterError: null,
    excluded: [],
    starredPlayers: [],
    starredTeams: [],
  }),
  withComputed((store) => {
    const followedPlayerIds = computed(
      () =>
        new Set(resolveFollowedPlayerIds(store.auto(), store.excluded(), store.starredPlayers())),
    );
    return {
      followedPlayerIds,
      followedTeams: computed(() => new Set(store.starredTeams())),
      autoIds: computed(() => new Set(store.auto().map((a) => a.playerId))),
      excludedSet: computed(() => new Set(store.excluded())),
      /** Changes whenever the followed set changes (used to trigger fetches). */
      followKey: computed(
        () => `${[...followedPlayerIds()].sort().join(",")}|${store.starredTeams().join(",")}`,
      ),
    };
  }),
  withMethods(
    (
      store,
      appStore = inject(AppStore),
      sleeper = inject(SleeperService),
      storage = inject(StorageService),
    ) => {
      let runId = 0;

      const persistFollows = (): void =>
        storage.setItem(NEWS_FOLLOWS_KEY, {
          players: store.starredPlayers(),
          teams: store.starredTeams(),
        });
      const persistExcluded = (): void => storage.setItem(NEWS_EXCLUDED_KEY, store.excluded());

      const toggle = (list: string[], id: string): string[] =>
        list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

      /**
       * Follow / unfollow one player. Rostered players are switched via the
       * exclusion list; everyone else via the starred list.
       */
      const setPlayerFollowed = (playerId: string, followed: boolean): void => {
        if (store.autoIds().has(playerId)) {
          const excluded = followed
            ? store.excluded().filter((x) => x !== playerId)
            : [...new Set([...store.excluded(), playerId])];
          patchState(store, { excluded });
          persistExcluded();
          if (!followed && store.starredPlayers().includes(playerId)) {
            patchState(store, {
              starredPlayers: store.starredPlayers().filter((x) => x !== playerId),
            });
            persistFollows();
          }
          return;
        }
        const starred = followed
          ? [...new Set([...store.starredPlayers(), playerId])]
          : store.starredPlayers().filter((x) => x !== playerId);
        patchState(store, { starredPlayers: starred });
        persistFollows();
      };

      return {
        setPlayerFollowed,

        restore(): void {
          const follows = storage.getItem<StoredFollows>(NEWS_FOLLOWS_KEY);
          patchState(store, {
            excluded: stringArray(storage.getItem<unknown>(NEWS_EXCLUDED_KEY)),
            starredPlayers: stringArray(follows?.players),
            starredTeams: stringArray(follows?.teams),
          });
        },

        /** Load the user's rosters across all leagues of the current season. */
        async refreshRosters(): Promise<void> {
          const id = ++runId;
          const user = appStore.user();
          if (!user) {
            patchState(store, { auto: [], leagues: [], rosterStatus: "idle", rosterError: null });
            return;
          }
          patchState(store, { rosterStatus: "loading", rosterError: null });
          try {
            const state = await firstValueFrom(
              sleeper.getNflState().pipe(catchError(() => of(null))),
            );
            const season =
              state?.season ??
              appStore.selectedLeague()?.season ??
              String(new Date().getFullYear());
            const leagues: League[] =
              (await firstValueFrom(sleeper.getLeaguesByUserId(user.user_id, season))) ?? [];
            const rosters = await Promise.all(
              leagues.map((l) =>
                firstValueFrom(
                  sleeper
                    .getLeagueRosters(l.league_id)
                    .pipe(catchError(() => of([] as LeagueRoster[]))),
                ),
              ),
            );
            if (id !== runId) return;
            const rostersByLeague = leagues.map((l, i) => ({
              leagueId: l.league_id,
              leagueName: l.name,
              playerIds: rosters[i].find((r) => r.owner_id === user.user_id)?.players ?? [],
            }));
            patchState(store, {
              auto: buildAutoFollow(rostersByLeague),
              leagues: rostersByLeague
                .filter((l) => l.playerIds.length > 0)
                .map((l) => ({ id: l.leagueId, name: l.leagueName })),
              rosterStatus: "ready",
            });
          } catch (error: unknown) {
            if (id !== runId) return;
            patchState(store, {
              rosterStatus: "error",
              rosterError: toErrorMessage(error, "Couldn't load your rosters."),
            });
          }
        },

        isFollowed(playerId: string): boolean {
          return store.followedPlayerIds().has(playerId);
        },

        togglePlayer(playerId: string): void {
          setPlayerFollowed(playerId, !store.followedPlayerIds().has(playerId));
        },

        toggleTeam(team: string): void {
          patchState(store, { starredTeams: toggle(store.starredTeams(), team) });
          persistFollows();
        },

        /** Switch off every rostered player of one league. */
        excludeLeague(leagueId: string): void {
          const ids = store
            .auto()
            .filter((a) => a.leagues.some((l) => l.id === leagueId))
            .map((a) => a.playerId);
          patchState(store, { excluded: [...new Set([...store.excluded(), ...ids])] });
          persistExcluded();
        },

        /** Switch every rostered player of one league back on. */
        includeLeague(leagueId: string): void {
          const ids = new Set(
            store
              .auto()
              .filter((a) => a.leagues.some((l) => l.id === leagueId))
              .map((a) => a.playerId),
          );
          patchState(store, { excluded: store.excluded().filter((x) => !ids.has(x)) });
          persistExcluded();
        },

        includeAll(): void {
          patchState(store, { excluded: [] });
          persistExcluded();
        },
      };
    },
  ),
  withHooks((store, appStore = inject(AppStore)) => ({
    onInit(): void {
      store.restore();
      let previousUser: string | null | undefined;
      effect(() => {
        const userId = appStore.user()?.user_id ?? null;
        if (userId === previousUser) return;
        previousUser = userId;
        untracked(() => void store.refreshRosters());
      });
    },
  })),
);
