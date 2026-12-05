import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { Observable, catchError, shareReplay, throwError } from "rxjs";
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

  private allPlayers$: Observable<Record<string, SleeperCatalogPlayer>> | null = null;

  /**
   * Full Sleeper player catalog (~5 MB). Cached for the session so Players, Draft,
   * Team and the stats panel share one download; a failed load is not cached.
   */
  getAllPlayers(): Observable<Record<string, SleeperCatalogPlayer>> {
    if (!this.allPlayers$) {
      this.allPlayers$ = this.http
        .get<Record<string, SleeperCatalogPlayer>>(`${BASE}/players/nfl`)
        .pipe(
          catchError((err: unknown) => {
            this.allPlayers$ = null;
            return throwError(() => err);
          }),
          shareReplay(1),
        );
    }
    return this.allPlayers$;
  }

  /** Future draft picks that changed hands in a league (all seasons). */
  getLeagueTradedPicks(leagueId: string): Observable<SleeperTradedPick[]> {
    return this.http.get<SleeperTradedPick[]>(`${BASE}/league/${leagueId}/traded_picks`);
  }

  getLeagueDrafts(leagueId: string): Observable<SleeperDraft[]> {
    return this.http.get<SleeperDraft[]>(`${BASE}/league/${leagueId}/drafts`);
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

  /**
   * Sleeper weekly projections (regular season), keyed by player_id.
   * Already account for matchup, role and injury designations.
   */
  getWeeklyProjections(
    season: string | number,
    week: number,
  ): Observable<Record<string, SleeperWeeklyProjection>> {
    return this.http.get<Record<string, SleeperWeeklyProjection>>(
      `${BASE}/projections/nfl/regular/${season}/${week}`,
    );
  }

  /** Every roster's matchup entry for a week (opponents share `matchup_id`). */
  getLeagueMatchups(leagueId: string, week: number): Observable<SleeperMatchupEntry[]> {
    return this.http.get<SleeperMatchupEntry[]>(`${BASE}/league/${leagueId}/matchups/${week}`);
  }

  getNflState(): Observable<NflState> {
    return this.http.get<NflState>(`${BASE}/state/nfl`);
  }
}
