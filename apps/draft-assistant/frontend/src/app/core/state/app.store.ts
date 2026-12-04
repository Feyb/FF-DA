import { inject } from "@angular/core";
import { signalStore, withState, withMethods, withHooks, patchState } from "@ngrx/signals";
import { League, SleeperUser } from "../models";
import { StorageService } from "../services/storage.service";

const STORAGE_KEY_USER = "draftAssistant.sleeperUser";
const STORAGE_KEY_LEAGUE = "draftAssistant.selectedLeague";
/** Legacy key from the Angular Material density setting (removed); cleared on init. */
const LEGACY_STORAGE_KEY_DENSITY = "draftAssistant.materialDensity";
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
    clearUser(): void {
      patchState(store, { user: null, selectedLeague: null });
      storage.removeItem(STORAGE_KEY_USER);
      storage.removeItem(STORAGE_KEY_LEAGUE);
    },
    toggleDarkMode(): void {
      const next = !store.darkMode();
      patchState(store, { darkMode: next });
      storage.setRawItem(STORAGE_KEY_DARK_MODE, String(next));
    },
    setDarkMode(darkMode: boolean): void {
      patchState(store, { darkMode });
      storage.setRawItem(STORAGE_KEY_DARK_MODE, String(darkMode));
    },
  })),
  withHooks((store, storage = inject(StorageService)) => ({
    onInit(): void {
      const savedUser = storage.getItem<SleeperUser>(STORAGE_KEY_USER);
      const savedLeague = storage.getItem<League>(STORAGE_KEY_LEAGUE);

      if (savedUser) patchState(store, { user: savedUser });
      if (savedLeague) patchState(store, { selectedLeague: savedLeague });

      storage.removeItem(LEGACY_STORAGE_KEY_DENSITY);

      const rawDarkMode = storage.getRawItem(STORAGE_KEY_DARK_MODE);
      if (rawDarkMode !== null) {
        patchState(store, { darkMode: rawDarkMode === "true" });
      } else {
        // Fall back to OS preference
        const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ?? false;
        patchState(store, { darkMode: prefersDark });
      }
    },
  })),
);
