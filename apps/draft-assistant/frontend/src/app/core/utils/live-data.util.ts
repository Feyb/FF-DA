import { Observable, catchError, map, of, switchMap, throwError, timeout } from "rxjs";

/** How long a live API call may take before the nightly asset is used instead. */
export const LIVE_TIMEOUT_MS = 8000;

/**
 * Try a sequence of live sources in order, then the nightly asset.
 *
 * A live source "wins" when it answers within LIVE_TIMEOUT_MS with a non-empty list.
 * Errors, timeouts and empty lists move on to the next candidate. The asset is the
 * last resort; if that fails too, the result is an empty list.
 */
export function liveFirst<T>(
  liveSources: Array<() => Observable<T[]>>,
  asset: () => Observable<T[]>,
): Observable<T[]> {
  const fallback$ = asset().pipe(catchError(() => of([] as T[])));

  return liveSources.reduceRight<Observable<T[]>>(
    (next$, live) =>
      live().pipe(
        timeout(LIVE_TIMEOUT_MS),
        map((items) => (Array.isArray(items) ? items : [])),
        switchMap((items) => (items.length ? of(items) : throwError(() => new Error("empty")))),
        catchError(() => next$),
      ),
    fallback$,
  );
}
