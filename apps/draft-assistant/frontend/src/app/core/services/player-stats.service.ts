import { HttpClient } from "@angular/common/http";
import { computed, inject, Injectable } from "@angular/core";
import { toObservable } from "@angular/core/rxjs-interop";
import { Observable, catchError, combineLatest, map, of, shareReplay, switchMap } from "rxjs";

import { SleeperService } from "../adapters/sleeper/sleeper.service";
import { SleeperCatalogPlayer } from "../models";
import { AppStore } from "../state/app.store";
import {
  GameLogEntry,
  ScoringSettings,
  SeasonSummary,
  SleeperGameLogRow,
  StatLine,
  buildGameLog,
  buildSeasonSummaries,
  toScoringSettings,
} from "../utils/fantasy-stats.util";

/** Seasons shown in the stats panel: current + this many previous. */
export const STATS_HISTORY_SEASONS = 3;

/**
 * Live Sleeper stats (CORS-open endpoints, no build-time ETL):
 * - season totals for every player: api.sleeper.app/v1/stats/nfl/regular/{year} (~1.2 MB, cached)
 * - per-player weekly game log with team/opponent: api.sleeper.com/stats/nfl/player/{id}
 *
 * Points are scored with the selected league's scoring settings.
 */
@Injectable({ providedIn: "root" })
export class PlayerStatsService {
  private readonly http = inject(HttpClient);
  private readonly appStore = inject(AppStore);
  private readonly sleeper = inject(SleeperService);

  private readonly totalsCache = new Map<number, Observable<Map<string, StatLine>>>();
  private readonly logCache = new Map<
    string,
    Observable<Record<string, SleeperGameLogRow | null>>
  >();
  private readonly summaryCache = new Map<string, Observable<Map<string, SeasonSummary>>>();

  /** League scoring, or null (→ Sleeper Half-PPR) when no league is selected. */
  readonly scoring = computed<ScoringSettings | null>(() =>
    toScoringSettings(this.appStore.selectedLeague()?.scoring_settings),
  );

  readonly scoringLabel = computed(() => {
    const s = this.scoring();
    if (!s) return "Half-PPR";
    const rec = s["rec"] ?? 0;
    const recLabel = rec >= 1 ? "PPR" : rec > 0 ? "Half-PPR" : "Standard";
    const passTd = s["pass_td"];
    return passTd && passTd !== 4
      ? `League · ${recLabel} · ${passTd}pt pass TD`
      : `League · ${recLabel}`;
  });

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
    map((catalog) => (id: string) => positionOf(catalog[id])),
    catchError(() => of((_id: string) => null as string | null)),
    shareReplay(1),
  );

  /** Raw season totals for every player (cached per season). Empty map on failure. */
  seasonTotals(season: number): Observable<Map<string, StatLine>> {
    let obs = this.totalsCache.get(season);
    if (!obs) {
      obs = this.http
        .get<Record<string, StatLine | null>>(
          `https://api.sleeper.app/v1/stats/nfl/regular/${season}`,
        )
        .pipe(
          map((raw) => {
            const out = new Map<string, StatLine>();
            for (const [id, stats] of Object.entries(raw ?? {})) if (stats) out.set(id, stats);
            return out;
          }),
          catchError((err: unknown) => {
            console.warn(`[PlayerStatsService] season totals ${season} unavailable`, err);
            this.totalsCache.delete(season);
            return of(new Map<string, StatLine>());
          }),
          shareReplay(1),
        );
      this.totalsCache.set(season, obs);
    }
    return obs;
  }

  /** Scored + ranked season summaries for every QB/RB/WR/TE (re-scored when the league changes). */
  seasonSummaries(season: number): Observable<Map<string, SeasonSummary>> {
    let obs = this.summaryCache.get(String(season));
    if (!obs) {
      obs = combineLatest([this.seasonTotals(season), this.positions$, this.scoring$]).pipe(
        map(([totals, positionOf, scoring]) =>
          buildSeasonSummaries(season, totals, positionOf, scoring),
        ),
        shareReplay(1),
      );
      this.summaryCache.set(String(season), obs);
    }
    return obs;
  }

  /** Weekly game log for one player and season, scored with league settings. */
  gameLog(playerId: string, season: number): Observable<GameLogEntry[]> {
    const key = `${playerId}:${season}`;
    let raw = this.logCache.get(key);
    if (!raw) {
      raw = this.http
        .get<Record<string, SleeperGameLogRow | null>>(
          `https://api.sleeper.com/stats/nfl/player/${encodeURIComponent(playerId)}?season_type=regular&season=${season}&grouping=week`,
        )
        .pipe(
          catchError((err: unknown) => {
            console.warn(`[PlayerStatsService] game log ${key} unavailable`, err);
            this.logCache.delete(key);
            return of({} as Record<string, SleeperGameLogRow | null>);
          }),
          shareReplay(1),
        );
      this.logCache.set(key, raw);
    }
    return raw.pipe(switchMap((rows) => this.scoring$.pipe(map((s) => buildGameLog(rows, s)))));
  }
}

function positionOf(player: SleeperCatalogPlayer | undefined): string | null {
  if (!player) return null;
  return player.position ?? null;
}
