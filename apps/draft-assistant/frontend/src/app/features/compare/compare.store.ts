import { computed, inject } from "@angular/core";
import { MatSnackBar } from "@angular/material/snack-bar";
import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from "@ngrx/signals";
import { StorageService } from "../../core/services/storage.service";
import {
  COMPARE_MAX_PLAYERS,
  COMPARE_MIN_PLAYERS,
  ComparePlayerSnapshot,
  mergeSnapshot,
  sanitizeSelection,
  toggleSelection,
} from "./compare.util";

export const COMPARE_STORAGE_KEY = "draftAssistant.compareSelection";

interface CompareState {
  /** Selected players, oldest selection first. */
  players: ComparePlayerSnapshot[];
}

/**
 * Root-provided Compare selection (REQ-PC-02). Survives navigation between the
 * Players and Draft pages and is persisted to localStorage via StorageService.
 */
export const CompareStore = signalStore(
  { providedIn: "root" },
  withState<CompareState>({ players: [] }),
  withComputed((store) => ({
    count: computed(() => store.players().length),
    selectedIds: computed(() => new Set(store.players().map((p) => p.playerId))),
    canCompare: computed(() => store.players().length >= COMPARE_MIN_PLAYERS),
  })),
  withMethods((store, storage = inject(StorageService), snackBar = inject(MatSnackBar)) => {
    const commit = (players: ComparePlayerSnapshot[]): void => {
      patchState(store, { players });
      storage.setItem(COMPARE_STORAGE_KEY, players);
    };
    return {
      isSelected(playerId: string): boolean {
        return store.selectedIds().has(playerId);
      },
      /** Adds or removes a player; drops the oldest selection when full (REQ-PC-03). */
      toggle(player: ComparePlayerSnapshot): void {
        const { next, dropped } = toggleSelection(store.players(), player, COMPARE_MAX_PLAYERS);
        commit(next);
        if (dropped) {
          snackBar.open(
            `Max ${COMPARE_MAX_PLAYERS} players — removed ${dropped.fullName} from comparison`,
            "OK",
            { duration: 3500 },
          );
        }
      },
      remove(playerId: string): void {
        commit(store.players().filter((p) => p.playerId !== playerId));
      },
      clear(): void {
        patchState(store, { players: [] });
        storage.removeItem(COMPARE_STORAGE_KEY);
      },
      /** Refreshes selected snapshots with fresher page data (unknown ids are ignored). */
      refresh(resolve: (playerId: string) => ComparePlayerSnapshot | null): void {
        let changed = false;
        const next = store.players().map((p) => {
          const fresh = resolve(p.playerId);
          if (!fresh) return p;
          changed = true;
          return mergeSnapshot(p, fresh);
        });
        if (changed) commit(next);
      },
    };
  }),
  withHooks((store, storage = inject(StorageService)) => ({
    onInit(): void {
      const saved = sanitizeSelection(storage.getItem<unknown>(COMPARE_STORAGE_KEY));
      if (saved.length > 0) patchState(store, { players: saved });
    },
  })),
);
