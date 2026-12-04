import { HttpClient, HttpParams } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { Observable } from "rxjs";
import { EspnNewsResponse, EspnScoreboardResponse } from "./espn-news.models";

const BASE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";

export interface EspnNewsQuery {
  /** ESPN athlete id. */
  athlete?: string | number;
  /** ESPN team id. */
  team?: string | number;
  limit?: number;
}

/** ESPN public NFL JSON (no key). Called directly from the browser. */
@Injectable({ providedIn: "root" })
export class EspnNewsService {
  private readonly http = inject(HttpClient);

  getNews(query: EspnNewsQuery = {}): Observable<EspnNewsResponse> {
    let params = new HttpParams();
    if (query.athlete != null) params = params.set("athlete", String(query.athlete));
    if (query.team != null) params = params.set("team", String(query.team));
    if (query.limit != null) params = params.set("limit", String(query.limit));
    return this.http.get<EspnNewsResponse>(`${BASE}/news`, { params });
  }

  getScoreboard(): Observable<EspnScoreboardResponse> {
    return this.http.get<EspnScoreboardResponse>(`${BASE}/scoreboard`);
  }
}
