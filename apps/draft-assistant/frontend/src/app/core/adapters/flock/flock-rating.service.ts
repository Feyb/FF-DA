import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { Observable, map, shareReplay } from "rxjs";
import { FlockPlayer } from "../../models";
import { liveFirst } from "../../utils/live-data.util";
import { normalizeName as normalizeNameUtil } from "../../utils/name-normalization.util";
import { nflSeason, rookieClass } from "../../utils/season.util";

// Rankings come live from the public Flock API (CORS-open). The nightly assets
// (scripts/fetch-flock-players.mjs) are the fallback when the API is unreachable.
const FLOCK_API_URL = "https://api.flockfantasy.com/rankings";

const FLOCK_ASSET_1QB_URL = "assets/flock/players-1qb.json";
const FLOCK_ASSET_SUPERFLEX_URL = "assets/flock/players-superflex.json";
const FLOCK_ASSET_ROOKIES_1QB_URL = "assets/flock/players-rookies-1qb.json";
const FLOCK_ASSET_ROOKIES_SF_URL = "assets/flock/players-rookies-sf.json";

interface FlockAssetPlayer {
  playerName?: string;
  position?: string;
  team?: string | null;
  averageRank?: number | null;
  averageTier?: number | null;
  averagePositionalRank?: number | null;
  averagePositionalTier?: number | null;
}

interface FlockAssetResponse {
  data?: FlockAssetPlayer[];
}

@Injectable({ providedIn: "root" })
export class FlockRatingService {
  private readonly http = inject(HttpClient);
  private readonly cache = new Map<string, Observable<FlockPlayer[]>>();

  fetchPlayers(superflex = false): Observable<FlockPlayer[]> {
    const cacheKey = superflex ? "superflex" : "1qb";
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    const format = superflex ? "SUPERFLEX" : "ONEQB";
    const obs$ = liveFirst([() => this.fetchLive({ format, year: String(nflSeason()) })], () =>
      this.fetchAsset(superflex ? FLOCK_ASSET_SUPERFLEX_URL : FLOCK_ASSET_1QB_URL),
    ).pipe(shareReplay({ bufferSize: 1, refCount: false }));

    this.cache.set(cacheKey, obs$);
    return obs$;
  }

  fetchRookies(superflex = false): Observable<FlockPlayer[]> {
    const cacheKey = superflex ? "rookies-sf" : "rookies-1qb";
    const cached = this.cache.get(cacheKey);
    if (cached) return cached;

    // Newest class first; Flock publishes the next class some time before the NFL draft.
    const format = superflex ? "PROSPECTS_SF" : "PROSPECTS";
    const classes = [rookieClass(), rookieClass() - 1];
    const obs$ = liveFirst(
      classes.map((year) => () => this.fetchLive({ format, year: String(year) })),
      () => this.fetchAsset(superflex ? FLOCK_ASSET_ROOKIES_SF_URL : FLOCK_ASSET_ROOKIES_1QB_URL),
    ).pipe(shareReplay({ bufferSize: 1, refCount: false }));

    this.cache.set(cacheKey, obs$);
    return obs$;
  }

  private fetchLive(params: Record<string, string>): Observable<FlockPlayer[]> {
    return this.http
      .get<FlockAssetResponse>(FLOCK_API_URL, { params: { pickType: "hybrid", ...params } })
      .pipe(map((response) => this.mapFlockAssetResponse(response)));
  }

  private fetchAsset(url: string): Observable<FlockPlayer[]> {
    return this.http
      .get<FlockAssetResponse>(url)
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
    }));
  }

  buildNameLookup(players: FlockPlayer[]): Map<string, FlockPlayer> {
    return new Map(players.map((player) => [this.normalizeName(player.playerName), player]));
  }

  normalizeName(name: string): string {
    return normalizeNameUtil(name);
  }
}
