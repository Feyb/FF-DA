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
import {
  PlayerAlert,
  SleeperAlertPlayer,
  StoredPlayerAlerts,
  TrendingEntry,
} from "../models/player-alert.model";
import { StorageService } from "../services/storage.service";
import { toErrorMessage } from "../utils/error.util";
import {
  countUnread,
  isCheckDue,
  markAllRead,
  mergeAlerts,
  runAlertCheck,
} from "../utils/player-alerts.util";
import { AppStore } from "./app.store";

const STORAGE_KEY_PREFIX = "draftAssistant.playerAlerts.";

export type PlayerAlertsStatus = "idle" | "loading" | "ready" | "noRoster" | "error";

interface PlayerAlertsState {
  leagueId: string | null;
  status: PlayerAlertsStatus;
  alerts: PlayerAlert[];
  baselineAt: number | null;
  lastCheckedAt: number | null;
  error: string | null;
}

const storageKey = (leagueId: string): string => `${STORAGE_KEY_PREFIX}${leagueId}`;

function readStored(raw: StoredPlayerAlerts | null): StoredPlayerAlerts | null {
  if (
    !raw ||
    typeof raw !== "object" ||
    !Array.isArray(raw.alerts) ||
    !raw.snapshot ||
    typeof raw.snapshot.players !== "object" ||
    raw.snapshot.players === null
  ) {
    return null;
  }
  return raw;
}

/**
 * Player Alerts feed for the selected league. Root-provided so the nav badge
 * and the Home card share it; a check runs whenever the selected league or user
 * changes (app load included), at most once per ALERT_CHECK_INTERVAL_MS per league.
 */
export const PlayerAlertsStore = signalStore(
  { providedIn: "root" },
  withState<PlayerAlertsState>({
    leagueId: null,
    status: "idle",
    alerts: [],
    baselineAt: null,
    lastCheckedAt: null,
    error: null,
  }),
  withComputed((store) => ({
    unreadCount: computed(() => countUnread(store.alerts())),
  })),
  withMethods(
    (
      store,
      appStore = inject(AppStore),
      sleeper = inject(SleeperService),
      storage = inject(StorageService),
    ) => {
      let runId = 0;

      const load = async (
        leagueId: string | null,
        userId: string | null,
        rosterPositions: string[],
      ): Promise<void> => {
        const id = ++runId;
        if (!leagueId) {
          patchState(store, {
            leagueId: null,
            status: "idle",
            alerts: [],
            baselineAt: null,
            lastCheckedAt: null,
            error: null,
          });
          return;
        }

        const now = Date.now();
        const stored = readStored(storage.getItem<StoredPlayerAlerts>(storageKey(leagueId)));
        patchState(store, {
          leagueId,
          alerts: stored ? mergeAlerts(stored.alerts, [], now) : [],
          baselineAt: stored?.baselineAt ?? null,
          lastCheckedAt: stored?.lastCheckedAt ?? null,
          error: null,
        });

        if (!userId) {
          patchState(store, { status: "noRoster" });
          return;
        }
        if (stored && !isCheckDue(stored.lastCheckedAt, now)) {
          patchState(store, { status: "ready" });
          return;
        }

        patchState(store, { status: "loading" });
        try {
          const noTrending = of([] as TrendingEntry[]);
          const [rosters, playersById, adds, drops] = await Promise.all([
            firstValueFrom(sleeper.getLeagueRosters(leagueId)),
            firstValueFrom(sleeper.getAllPlayers()),
            firstValueFrom(
              sleeper.getTrendingPlayers("add", 100).pipe(catchError(() => noTrending)),
            ),
            firstValueFrom(
              sleeper.getTrendingPlayers("drop", 100).pipe(catchError(() => noTrending)),
            ),
          ]);
          if (id !== runId) return;

          const myRoster = rosters.find((r) => r.owner_id === userId);
          if (!myRoster) {
            patchState(store, { status: "noRoster" });
            return;
          }

          const result = runAlertCheck({
            stored,
            myPlayerIds: myRoster.players ?? [],
            leagueRosteredIds: rosters.flatMap((r) => r.players ?? []),
            rosterPositions,
            playersById: playersById as Record<string, SleeperAlertPlayer>,
            adds,
            drops,
            now: Date.now(),
          });
          storage.setItem(storageKey(leagueId), result.next);
          patchState(store, {
            status: "ready",
            alerts: result.next.alerts,
            baselineAt: result.next.baselineAt,
            lastCheckedAt: result.next.lastCheckedAt,
          });
        } catch (error: unknown) {
          if (id !== runId) return;
          patchState(store, {
            status: "error",
            error: toErrorMessage(error, "Failed to check player alerts."),
          });
        }
      };

      return {
        loadForSelection(): Promise<void> {
          const league = appStore.selectedLeague();
          return load(
            league?.league_id ?? null,
            appStore.user()?.user_id ?? null,
            league?.roster_positions ?? [],
          );
        },
        markAllRead(): void {
          const leagueId = store.leagueId();
          if (!leagueId || store.unreadCount() === 0) return;
          const alerts = markAllRead(store.alerts());
          patchState(store, { alerts });
          const stored = readStored(storage.getItem<StoredPlayerAlerts>(storageKey(leagueId)));
          if (stored) storage.setItem(storageKey(leagueId), { ...stored, alerts });
        },
      };
    },
  ),
  withHooks((store, appStore = inject(AppStore)) => ({
    onInit(): void {
      let previousKey: string | null = null;
      effect(() => {
        const key = `${appStore.selectedLeague()?.league_id ?? ""}|${appStore.user()?.user_id ?? ""}`;
        if (key === previousKey) return;
        previousKey = key;
        untracked(() => void store.loadForSelection());
      });
    },
  })),
);
