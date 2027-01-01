import { HttpClient } from "@angular/common/http";
import { Observable, catchError, map, of, shareReplay, switchMap, throwError, timeout } from "rxjs";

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

/** Shares one load per key. `shareReplay` forgets an error, so a failed load runs again. */
export function cachedBy<K, T>(load: (key: K) => Observable<T>): (key: K) => Observable<T> {
  const cache = new Map<K, Observable<T>>();
  return (key) => {
    const cached = cache.get(key) ?? load(key).pipe(shareReplay(1));
    cache.set(key, cached);
    return cached;
  };
}

/** A list from a synced asset file; a missing or broken file is an empty list. */
export function assetList<T>(http: HttpClient, url: string): Observable<T[]> {
  return http.get<T[]>(url).pipe(
    map((items) => (Array.isArray(items) ? items : [])),
    catchError(() => of([])),
  );
}
