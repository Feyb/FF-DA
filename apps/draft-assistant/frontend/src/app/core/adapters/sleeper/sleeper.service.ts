import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { Observable, shareReplay } from "rxjs";
import {
  League,
  NflState,
  SleeperDraft,
  SleeperDraftPick,
  SleeperMatchupEntry,
  SleeperTradedPick,
  LeagueRoster,
  LeagueUser,
  SleeperCatalogPlayer,
  SleeperWeeklyProjection,
  SleeperUser,
} from "../../models";

const BASE = "https://api.sleeper.app/v1";

/** Projected stats by player ID. ADP per draft format is among them. */
export type SleeperSeasonProjections = Record<string, Record<string, unknown> | null>;

@Injectable({ providedIn: "root" })
export class SleeperService {
  private readonly http = inject(HttpClient);

  getUserByUsername(username: string): Observable<SleeperUser> {
    return this.http.get<SleeperUser>(`${BASE}/user/${username}`);
  }

  getLeaguesByUserId(userId: string, season: string): Observable<League[]> {
    return this.http.get<League[]>(`${BASE}/user/${userId}/leagues/nfl/${season}`);
  }

  getLeagueById(leagueId: string): Observable<League> {
    return this.http.get<League>(`${BASE}/league/${leagueId}`);
  }

  getLeagueRosters(leagueId: string): Observable<LeagueRoster[]> {
    return this.http.get<LeagueRoster[]>(`${BASE}/league/${leagueId}/rosters`);
  }

  getLeagueUsers(leagueId: string): Observable<LeagueUser[]> {
    return this.http.get<LeagueUser[]>(`${BASE}/league/${leagueId}/users`);
  }

  private readonly allPlayers$ = this.http
    .get<Record<string, SleeperCatalogPlayer>>(`${BASE}/players/nfl`)
    .pipe(shareReplay(1));

  /** About 5 MB, so all pages share one download per session. A failed load is not cached. */
  getAllPlayers(): Observable<Record<string, SleeperCatalogPlayer>> {
    return this.allPlayers$;
  }

  getLeagueTradedPicks(leagueId: string): Observable<SleeperTradedPick[]> {
    return this.http.get<SleeperTradedPick[]>(`${BASE}/league/${leagueId}/traded_picks`);
  }

  getLeagueDrafts(leagueId: string): Observable<SleeperDraft[]> {
    return this.http.get<SleeperDraft[]>(`${BASE}/league/${leagueId}/drafts`);
  }

  getUserDrafts(userId: string, season: number): Observable<SleeperDraft[]> {
    return this.http.get<SleeperDraft[]>(`${BASE}/user/${userId}/drafts/nfl/${season}`);
  }

  getDraft(draftId: string): Observable<SleeperDraft> {
    return this.http.get<SleeperDraft>(`${BASE}/draft/${draftId}`);
  }

  getDraftPicks(draftId: string): Observable<SleeperDraftPick[]> {
    return this.http.get<SleeperDraftPick[]>(`${BASE}/draft/${draftId}/picks`);
  }

  getTradedDraftPicks(draftId: string): Observable<SleeperTradedPick[]> {
    return this.http.get<SleeperTradedPick[]>(`${BASE}/draft/${draftId}/traded_picks`);
  }

  getTrendingPlayers(
    type: "add" | "drop" = "add",
    limit = 100,
  ): Observable<{ player_id: string; count: number }[]> {
    return this.http.get<{ player_id: string; count: number }[]>(
      `${BASE}/players/nfl/trending/${type}?limit=${limit}`,
    );
  }

  /** Sleeper's projections already account for matchup, role and injury designations. */
  getWeeklyProjections(
    season: string | number,
    week: number,
  ): Observable<Record<string, SleeperWeeklyProjection>> {
    return this.http.get<Record<string, SleeperWeeklyProjection>>(
      `${BASE}/projections/nfl/regular/${season}/${week}`,
    );
  }

  getSeasonProjections(season: number): Observable<SleeperSeasonProjections> {
    return this.http.get<SleeperSeasonProjections>(`${BASE}/projections/nfl/regular/${season}`);
  }

  getLeagueMatchups(leagueId: string, week: number): Observable<SleeperMatchupEntry[]> {
    return this.http.get<SleeperMatchupEntry[]>(`${BASE}/league/${leagueId}/matchups/${week}`);
  }

  getNflState(): Observable<NflState> {
    return this.http.get<NflState>(`${BASE}/state/nfl`);
  }
}
