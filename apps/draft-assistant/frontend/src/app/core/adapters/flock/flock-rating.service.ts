import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { Observable, map } from "rxjs";
import { FlockPlayer } from "../../models";
import { cachedBy, liveFirst } from "../../utils/live-data.util";
import { nflSeason, rookieClass } from "../../utils/season.util";

const FLOCK_API_URL = "https://api.flockfantasy.com/rankings";

interface FlockAssetPlayer {
  playerName?: string;
  position?: string;
  team?: string | null;
  averageRank?: number | null;
  averageTier?: number | null;
  averagePositionalRank?: number | null;
  averagePositionalTier?: number | null;
  draftYear?: number | null;
}

interface FlockAssetResponse {
  data?: FlockAssetPlayer[];
}

@Injectable({ providedIn: "root" })
export class FlockRatingService {
  private readonly http = inject(HttpClient);

  readonly fetchPlayers = cachedBy((superflex: boolean) =>
    liveFirst([() => this.fetchLive(superflex ? "SUPERFLEX" : "ONEQB", nflSeason())], () =>
      this.fetchRanking(`assets/flock/players-${superflex ? "superflex" : "1qb"}.json`),
    ),
  );

  /** Newest class first; Flock publishes the next class some time before the NFL draft. */
  readonly fetchRookies = cachedBy((superflex: boolean) =>
    liveFirst(
      [rookieClass(), rookieClass() - 1].map(
        (year) => () => this.fetchLive(superflex ? "PROSPECTS_SF" : "PROSPECTS", year),
      ),
      () => this.fetchRanking(`assets/flock/players-rookies-${superflex ? "sf" : "1qb"}.json`),
    ),
  );

  private fetchLive(format: string, year: number): Observable<FlockPlayer[]> {
    return this.fetchRanking(FLOCK_API_URL, { pickType: "hybrid", format, year });
  }

  private fetchRanking(
    url: string,
    params: Record<string, string | number> = {},
  ): Observable<FlockPlayer[]> {
    return this.http
      .get<FlockAssetResponse>(url, { params })
      .pipe(map((response) => this.mapFlockAssetResponse(response)));
  }

  private mapFlockAssetResponse(response: FlockAssetResponse): FlockPlayer[] {
    return (response?.data ?? []).map((player) => ({
      playerName: (player.playerName ?? "").trim(),
      position: player.position ?? "",
      team: player.team ?? null,
      averageRank: player.averageRank ?? null,
      averageTier: player.averageTier ?? null,
      averagePositionalRank: player.averagePositionalRank ?? null,
      averagePositionalTier: player.averagePositionalTier ?? null,
      draftYear: player.draftYear ?? null,
    }));
  }
}
