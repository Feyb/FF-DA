import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { catchError, map, Observable, of, shareReplay } from "rxjs";
import { NflDefenseStatsAsset } from "../../models";

/** Slim nflverse player-stats record (totals of the latest finished regular season). */
export interface NflversePlayerStats {
  player_id: string;
  player_name: string;
  season: number;
  games: number;
  targets: number;
  receptions: number;
  target_share?: number;
  air_yards_share?: number;
  wopr?: number;
  snap_pct?: number;
  racr?: number;
  receiving_yards: number;
  rushing_yards: number;
  rushing_attempts: number;
  rushing_tds: number;
  passing_yards: number;
  passing_tds: number;
  /** Expected points added per dropback; only for passers with at least 100 dropbacks. */
  epa_per_dropback?: number;
  /** Expected points added by runs, per game; same passers. */
  rush_epa_per_game?: number;
}

/** pfr_advstats record. */
export interface NflversePfrStats {
  player_id: string;
  season: number;
  /** Average depth of target. */
  adot?: number;
  ybc_a?: number;
  yac_a?: number;
  /** Broken tackles on runs. */
  broken_tackles?: number;
  /** Share of targets dropped, 0–1. */
  drop_pct?: number;
}

/** Next Gen Stats record. */
export interface NflverseNgsStats {
  player_id: string;
  season: number;
  cpoe?: number;
  avg_intended_air_yards?: number;
  passer_rating?: number;
  rush_yards_over_expected_per_att?: number;
  avg_separation?: number;
  avg_cushion?: number;
  catch_percentage?: number;
}

/** ff_opportunity record. */
export interface NflverseFfOpportunity {
  player_id: string;
  season: number;
  weighted_opportunity: number;
}

/** draft_picks record. */
export interface NflverseDraftPick {
  player_id: string;
  season: number;
  round: number | null;
  pick: number | null;
  position: string | null;
}

interface AssetEnvelope<T> {
  generatedAt: string;
  players: T[];
}

@Injectable({ providedIn: "root" })
export class NflverseService {
  private readonly http = inject(HttpClient);

  /** Every asset is keyed by the Sleeper player ID. */
  private load<T>(path: string): Observable<Map<string, T>> {
    return this.http.get<AssetEnvelope<T>>(`assets/nflverse/${path}`).pipe(
      map((envelope) => {
        const m = new Map<string, T>();
        for (const p of envelope.players) {
          m.set((p as Record<string, unknown>)["player_id"] as string, p);
        }
        return m;
      }),
      catchError(() => of(new Map<string, T>())),
      shareReplay(1),
    );
  }

  readonly playerStats$: Observable<Map<string, NflversePlayerStats>> =
    this.load<NflversePlayerStats>("player-stats.json");

  readonly pfrAdvStats$: Observable<Map<string, NflversePfrStats>> =
    this.load<NflversePfrStats>("pfr-advstats.json");

  readonly ngsStats$: Observable<Map<string, NflverseNgsStats>> =
    this.load<NflverseNgsStats>("ngs-stats.json");

  readonly ffOpportunity$: Observable<Map<string, NflverseFfOpportunity>> =
    this.load<NflverseFfOpportunity>("ff-opportunity.json");

  readonly draftPicks$: Observable<Map<string, NflverseDraftPick>> =
    this.load<NflverseDraftPick>("draft-picks.json");

  readonly defenseStats$: Observable<NflDefenseStatsAsset | null> = this.http
    .get<NflDefenseStatsAsset>("assets/nflverse/defense-stats.json")
    .pipe(
      catchError(() => of(null)),
      shareReplay(1),
    );
}
