import { Observable, catchError, map, of, switchMap, throwError, timeout } from "rxjs";

export const LIVE_TIMEOUT_MS = 8000;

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
