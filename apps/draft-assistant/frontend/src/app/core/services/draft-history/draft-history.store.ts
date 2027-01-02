import { computed, inject } from "@angular/core";
import { patchState, signalStore, withComputed, withMethods, withState } from "@ngrx/signals";
import { rxMethod } from "@ngrx/signals/rxjs-interop";
import {
  catchError,
  concatMap,
  EMPTY,
  expand,
  forkJoin,
  from,
  map,
  mergeMap,
  Observable,
  of,
  pipe,
  switchMap,
  tap,
  toArray,
} from "rxjs";
import { SleeperService } from "../../adapters/sleeper/sleeper.service";
import type { League, SleeperDraft } from "../../models";
import { DraftHistoryDb, type StoredManager } from "./draft-history.db";
import {
  type HistoryDraft,
  isHistoryDraft,
  toHistoryDraft,
  withKindOfLeague,
} from "./draft-history.util";

export interface DraftHistoryRequest {
  managerIds: string[];
  /** The user's league of the draft; null for a draft opened by its link. */
  league: Pick<League, "league_id" | "previous_league_id" | "settings"> | null;
}

interface DraftHistoryState {
  /** "failed" can still have drafts: those that did load. */
  status: "idle" | "loading" | "ready" | "failed" | "deleted" | "deleteFailed";
  request: DraftHistoryRequest | null;
  drafts: HistoryDraft[];
  /** The user's league and its earlier seasons, for the weight of a draft. */
  ownLeagueIds: string[];
}

const MAX_PARALLEL_REQUESTS = 8;
const CHECK_INTERVAL_MS = 86_400_000;
/** Sleeper's first season. */
const FIRST_SEASON = 2017;

const unique = <T>(values: T[]): T[] => [...new Set(values)];
const failedAs =
  <F>(fallback: F) =>
  <T>(source: Observable<T>): Observable<T | F> =>
    source.pipe(catchError(() => of(fallback)));

export const DraftHistoryStore = signalStore(
  { providedIn: "root" },
  withState<DraftHistoryState>({ status: "idle", request: null, drafts: [], ownLeagueIds: [] }),
  withComputed((store) => ({
    /** The drafts in which a manager made a pick, newest first. Without one he has no entry. */
    draftsByManager: computed((): Map<string, HistoryDraft[]> => {
      const league = store.request()?.league;
      const ownLeagueIds = new Set<string | null>(store.ownLeagueIds());
      const drafts = store
        .drafts()
        .map((d) => (league && ownLeagueIds.has(d.leagueId) ? withKindOfLeague(d, league) : d));
      const byManager = new Map<string, HistoryDraft[]>();
      for (const draft of drafts.sort((a, b) => b.startTime - a.startTime)) {
        for (const managerId of new Set(draft.picks.map((pick) => pick.managerId))) {
          if (managerId === null) continue;
          byManager.set(managerId, [...(byManager.get(managerId) ?? []), draft]);
        }
      }
      return byManager;
    }),
  })),
  withMethods((store, sleeper = inject(SleeperService), db = inject(DraftHistoryDb)) => {
    /** Runs the steps one after another, so the limit counts for all of them together. */
    const inParallel = <T, R>(items: T[], task: (item: T) => Observable<R>): Observable<R[]> =>
      from(items).pipe(mergeMap(task, MAX_PARALLEL_REQUESTS), toArray());

    const readStored = async (managerIds: string[]) => {
      const managers = await db.managers(managerIds);
      const drafts = await db.drafts(unique(managers.flatMap((m) => m.draftIds)));
      return { managers: new Map(managers.map((m) => [m.managerId, m])), drafts };
    };

    const findOwnLeagues = (league: DraftHistoryRequest["league"]): Observable<string[]> => {
      if (!league) return of([]);
      const isLeagueId = (id: string | null | undefined): id is string => !!id && id !== "0";
      const previous = (from: NonNullable<DraftHistoryRequest["league"]>) =>
        isLeagueId(from.previous_league_id)
          ? sleeper.getLeagueById(from.previous_league_id)
          : EMPTY;
      return from(db.league(league.league_id)).pipe(
        switchMap((stored) =>
          stored
            ? of(stored.ownLeagueIds)
            : of(league).pipe(
                expand(previous),
                map((l) => l.league_id),
                toArray(),
                tap((ownLeagueIds) => {
                  void db.putLeague({ leagueId: league.league_id, ownLeagueIds });
                }),
              ),
        ),
        failedAs([league.league_id]),
      );
    };

    /** The list of each manager; null for a manager when one of his seasons did not load. */
    const listDrafts = (managerIds: string[]) => {
      const seasonCount = new Date(Date.now()).getFullYear() - FIRST_SEASON + 1;
      const requests = managerIds.flatMap((managerId) =>
        Array.from({ length: seasonCount }, (_, i) => ({ managerId, season: FIRST_SEASON + i })),
      );
      return inParallel(requests, ({ managerId, season }) =>
        sleeper.getUserDrafts(managerId, season).pipe(
          map((drafts) => ({ managerId, drafts: (drafts ?? []).filter(isHistoryDraft) })),
          failedAs({ managerId, drafts: null }),
        ),
      );
    };

    const loadPicks = (drafts: SleeperDraft[]): Observable<HistoryDraft[]> =>
      inParallel(drafts, (draft) =>
        sleeper.getDraftPicks(draft.draft_id).pipe(
          map((picks) => toHistoryDraft(draft, picks ?? [])),
          // Stored at once, so that leaving the page early loses nothing.
          tap((loaded) => void db.putDraft(loaded)),
          failedAs(null),
        ),
      ).pipe(map((loaded) => loaded.filter((draft) => draft !== null)));

    const update = (managerIds: string[], stored: Map<string, StoredManager>) =>
      listDrafts(managerIds).pipe(
        switchMap((lists) => {
          const listed = new Map(
            lists.flatMap(({ drafts }) => drafts ?? []).map((draft) => [draft.draft_id, draft]),
          );
          return from(db.drafts([...listed.keys()])).pipe(
            switchMap((known) => {
              const knownIds = new Set(known.map((draft) => draft.draftId));
              const missing = [...listed.values()].filter((d) => !knownIds.has(d.draft_id));
              return loadPicks(missing).pipe(map((loaded) => [...known, ...loaded]));
            }),
            map((drafts) => {
              const loadedIds = new Set(drafts.map((draft) => draft.draftId));
              const managers = managerIds.map((managerId): StoredManager => {
                const own = lists.filter((list) => list.managerId === managerId);
                const ids = own.flatMap(({ drafts }) => (drafts ?? []).map((d) => d.draft_id));
                const complete =
                  own.every(({ drafts }) => drafts !== null) &&
                  ids.every((id) => loadedIds.has(id));
                const before = stored.get(managerId)?.draftIds ?? [];
                return {
                  managerId,
                  draftIds: unique([...before, ...ids.filter((id) => loadedIds.has(id))]),
                  checkedAt: complete ? Date.now() : 0,
                };
              });
              return { drafts, managers };
            }),
          );
        }),
      );

    const loadHistory = ({ managerIds, league }: DraftHistoryRequest): Observable<unknown> =>
      forkJoin([readStored(managerIds), findOwnLeagues(league)]).pipe(
        switchMap(([stored, ownLeagueIds]) => {
          const due = managerIds.filter(
            (id) => Date.now() - (stored.managers.get(id)?.checkedAt ?? 0) >= CHECK_INTERVAL_MS,
          );
          patchState(store, {
            drafts: stored.drafts,
            ownLeagueIds,
            status: due.length ? "loading" : "ready",
          });
          if (due.length === 0) return EMPTY;

          return update(due, stored.managers).pipe(
            concatMap(async ({ drafts, managers }) => {
              await db.putManagers(managers);
              return { drafts, complete: managers.every((m) => m.checkedAt > 0) };
            }),
            tap(({ drafts, complete }) => {
              const byId = new Map([...stored.drafts, ...drafts].map((d) => [d.draftId, d]));
              patchState(store, {
                drafts: [...byId.values()],
                status: complete ? "ready" : "failed",
              });
            }),
          );
        }),
        catchError(() => {
          patchState(store, { status: "failed" });
          return EMPTY;
        }),
      );

    /** A new request ends the one before; null only ends it. */
    const run = rxMethod<DraftHistoryRequest | null>(
      pipe(switchMap((request) => (request ? loadHistory(request) : EMPTY))),
    );

    const load = (request: DraftHistoryRequest): void => {
      patchState(store, { request, status: "loading" });
      run(request);
    };

    return {
      load,
      retry(): void {
        const request = store.request();
        if (request) load(request);
      },
      async deleteHistory(): Promise<void> {
        run(null);
        try {
          await db.clear();
          patchState(store, { drafts: [], ownLeagueIds: [], status: "deleted" });
        } catch {
          patchState(store, { status: "deleteFailed" });
        }
      },
    };
  }),
);
