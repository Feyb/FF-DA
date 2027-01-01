import { computed, effect, inject, untracked } from "@angular/core";
import { signalStore, withState, withMethods, withHooks, patchState } from "@ngrx/signals";
import { League, SleeperUser } from "../models";
import { StorageService } from "../services/storage.service";

const STORAGE_KEY_USER = "draftAssistant.sleeperUser";
const STORAGE_KEY_LEAGUE = "draftAssistant.selectedLeague";
const STORAGE_KEY_DARK_MODE = "draftAssistant.darkMode";

export interface AppState {
  user: SleeperUser | null;
  selectedLeague: League | null;
  darkMode: boolean;
}

export const AppStore = signalStore(
  { providedIn: "root" },
  withState<AppState>({
    user: null,
    selectedLeague: null,
    darkMode: false,
  }),
  withMethods((store, storage = inject(StorageService)) => ({
    setUser(user: SleeperUser): void {
      patchState(store, { user });
      storage.setItem(STORAGE_KEY_USER, user);
    },
    setSelectedLeague(league: League): void {
      patchState(store, { selectedLeague: league });
      storage.setItem(STORAGE_KEY_LEAGUE, league);
    },
    toggleDarkMode(): void {
      const next = !store.darkMode();
      patchState(store, { darkMode: next });
      storage.setRawItem(STORAGE_KEY_DARK_MODE, String(next));
    },
  })),
  withHooks((store, storage = inject(StorageService)) => ({
    onInit(): void {
      const savedUser = storage.getItem<SleeperUser>(STORAGE_KEY_USER);
      const savedLeague = storage.getItem<League>(STORAGE_KEY_LEAGUE);

      if (savedUser) patchState(store, { user: savedUser });
      if (savedLeague) patchState(store, { selectedLeague: savedLeague });

      const rawDarkMode = storage.getRawItem(STORAGE_KEY_DARK_MODE);
      if (rawDarkMode !== null) {
        patchState(store, { darkMode: rawDarkMode === "true" });
      } else {
        const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ?? false;
        patchState(store, { darkMode: prefersDark });
      }
    },
  })),
);

/** Runs now and after each change of league, but not when the league's own data is refreshed. */
export function onLeagueChange(load: () => void): void {
  const appStore = inject(AppStore);
  const leagueId = computed(() => appStore.selectedLeague()?.league_id ?? null);
  effect(() => {
    leagueId();
    untracked(load);
  });
}
