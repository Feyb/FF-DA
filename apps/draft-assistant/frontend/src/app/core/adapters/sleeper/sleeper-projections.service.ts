import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { Observable, catchError, map, of, shareReplay, tap, timeout } from "rxjs";
import { LIVE_TIMEOUT_MS } from "../../utils/live-data.util";
import { SleeperWeeklyProjection, parseSleeperProjections } from "./sleeper-projections.util";

const PROJECTIONS_BASE = "https://api.sleeper.app/projections/nfl";
const POSITIONS = ["QB", "RB", "WR", "TE"];

/**
 * Sleeper weekly projections (unofficial, public, no key). Errors, timeouts and
 * unexpected shapes resolve to an empty map so callers can fall back (REQ-SS-06).
 */
@Injectable({ providedIn: "root" })
export class SleeperProjectionsService {
  private readonly http = inject(HttpClient);
  private readonly cache = new Map<string, Observable<Map<string, SleeperWeeklyProjection>>>();

  getWeeklyProjections(
    season: string | number,
    week: number,
  ): Observable<Map<string, SleeperWeeklyProjection>> {
    const key = `${season}-${week}`;
    const cached = this.cache.get(key);
    if (cached) return cached;

    const query = ["season_type=regular", ...POSITIONS.map((p) => `position[]=${p}`)].join("&");
    const obs$ = this.http.get<unknown>(`${PROJECTIONS_BASE}/${season}/${week}?${query}`).pipe(
      timeout(LIVE_TIMEOUT_MS),
      map(parseSleeperProjections),
      catchError(() => of(new Map<string, SleeperWeeklyProjection>())),
      // Don't pin a failed/empty fetch for the session; the next request retries.
      tap((projections) => {
        if (projections.size === 0) this.cache.delete(key);
      }),
      shareReplay({ bufferSize: 1, refCount: false }),
    );
    this.cache.set(key, obs$);
    return obs$;
  }
}
