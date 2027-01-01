import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { catchError, map, Observable, of, shareReplay } from "rxjs";
import { NflDefenseStatsAsset } from "../../models";
import type { PlayerWeek } from "../../utils/trade-hint.util";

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
  epa_per_dropback?: number;
  rush_epa_per_game?: number;
}

export interface NflversePfrStats {
  player_id: string;
  season: number;
  adot?: number;
  ybc_a?: number;
  yac_a?: number;
  broken_tackles?: number;
  drop_pct?: number;
}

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

export interface NflverseFfOpportunity {
  player_id: string;
  season: number;
  weighted_opportunity: number;
}

/** Written by scripts/fetch-expected-points.mjs with Sleeper's stat names. */
export interface NflverseExpectedPoints {
  player_id: string;
  season: number;
  weeks: PlayerWeek[];
}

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

  private load<T extends { player_id: string }>(path: string): Observable<Map<string, T>> {
    return this.http.get<AssetEnvelope<T>>(`assets/nflverse/${path}`).pipe(
      map(({ players }) => new Map(players.map((p) => [p.player_id, p]))),
      catchError(() => of(new Map<string, T>())),
      shareReplay(1),
    );
  }

  readonly playerStats$ = this.load<NflversePlayerStats>("player-stats.json");

  readonly pfrAdvStats$ = this.load<NflversePfrStats>("pfr-advstats.json");

  readonly ngsStats$ = this.load<NflverseNgsStats>("ngs-stats.json");

  readonly ffOpportunity$ = this.load<NflverseFfOpportunity>("ff-opportunity.json");

  readonly expectedPoints$ = this.load<NflverseExpectedPoints>("expected-points.json");

  readonly draftPicks$ = this.load<NflverseDraftPick>("draft-picks.json");

  readonly defenseStats$: Observable<NflDefenseStatsAsset | null> = this.http
    .get<NflDefenseStatsAsset>("assets/nflverse/defense-stats.json")
    .pipe(
      catchError(() => of(null)),
      shareReplay(1),
    );
}
