import { HttpClient } from "@angular/common/http";
import { computed, inject, Injectable } from "@angular/core";
import { toObservable } from "@angular/core/rxjs-interop";
import { Observable, catchError, combineLatest, map, of, shareReplay, switchMap } from "rxjs";

import { SleeperService } from "../adapters/sleeper/sleeper.service";
import { AppStore } from "../state/app.store";
import { cachedBy } from "../utils/live-data.util";
import { isProspect } from "../utils/prospect.util";
import {
  GameLogEntry,
  ScoringSettings,
  SleeperGameLogRow,
  StatLine,
  buildGameLog,
  buildSeasonSummaries,
  scoringLabel,
  toScoringSettings,
} from "../utils/fantasy-stats.util";

export const STATS_HISTORY_SEASONS = 3;

@Injectable({ providedIn: "root" })
export class PlayerStatsService {
  private readonly http = inject(HttpClient);
  private readonly appStore = inject(AppStore);
  private readonly sleeper = inject(SleeperService);

  readonly scoring = computed<ScoringSettings | null>(() =>
    toScoringSettings(this.appStore.selectedLeague()?.scoring_settings),
  );

  readonly scoringLabel = computed(() => scoringLabel(this.scoring()));

  /**
   * The season whose stats the lists show: the league's season once games have
   * been played, otherwise the last completed one.
   */
  readonly primarySeason = computed(() => {
    const league = this.appStore.selectedLeague();
    const season = Number(league?.season ?? new Date().getUTCFullYear());
    const preseason = !league || league.status === "pre_draft" || league.status === "drafting";
    return preseason ? season - 1 : season;
  });

  readonly seasons = computed(() => {
    const top = this.primarySeason();
    return Array.from({ length: STATS_HISTORY_SEASONS + 1 }, (_, i) => top - i);
  });

  private readonly scoring$ = toObservable(this.scoring);

  private readonly positions$ = this.sleeper.getAllPlayers().pipe(
    map((catalog) => (id: string) => catalog[id]?.position ?? null),
    catchError(() => of((_id: string) => null as string | null)),
    shareReplay(1),
  );

  private readonly loadTotals = cachedBy((season: number) =>
    this.http
      .get<Record<string, StatLine | null>>(
        `https://api.sleeper.app/v1/stats/nfl/regular/${season}`,
      )
      .pipe(
        map(
          (raw) =>
            new Map(
              Object.entries(raw ?? {}).filter((entry): entry is [string, StatLine] => !!entry[1]),
            ),
        ),
      ),
  );

  private readonly loadGameLog = cachedBy((playerAndSeason: string) => {
    const [playerId, season] = playerAndSeason.split(":");
    return this.http.get<Record<string, SleeperGameLogRow | null>>(
      `https://api.sleeper.com/stats/nfl/player/${encodeURIComponent(playerId)}?season_type=regular&season=${season}&grouping=week`,
    );
  });

  readonly seasonSummaries = cachedBy((season: number) =>
    combineLatest([this.seasonTotals(season), this.positions$, this.scoring$]).pipe(
      map(([totals, positionOf, scoring]) =>
        buildSeasonSummaries(season, totals, positionOf, scoring),
      ),
    ),
  );

  seasonTotals(season: number): Observable<Map<string, StatLine>> {
    return this.loadTotals(season).pipe(
      catchError((err: unknown) => {
        console.warn(`[PlayerStatsService] season totals ${season} unavailable`, err);
        return of(new Map<string, StatLine>());
      }),
    );
  }

  gameLog(playerId: string, season: number): Observable<GameLogEntry[]> {
    // Sleeper does not know prospects, so they have no games to ask for.
    if (isProspect(playerId)) return of([]);
    return this.loadGameLog(`${playerId}:${season}`).pipe(
      catchError((err: unknown) => {
        console.warn(`[PlayerStatsService] game log ${playerId} ${season} unavailable`, err);
        return of({} as Record<string, SleeperGameLogRow | null>);
      }),
      switchMap((rows) => this.scoring$.pipe(map((s) => buildGameLog(rows, s)))),
    );
  }
}
