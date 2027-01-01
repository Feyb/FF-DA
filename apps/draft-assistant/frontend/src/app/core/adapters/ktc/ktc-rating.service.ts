import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { Observable, catchError, map, of, retry, shareReplay } from "rxjs";
import { KtcPlayer, TeamViewPlayer, TeamViewRating } from "../../models";
import { cachedBy } from "../../utils/live-data.util";

@Injectable({ providedIn: "root" })
export class KtcRatingService {
  private readonly http = inject(HttpClient);

  /** An empty list counts as a failed load, so the next caller tries again. */
  private readonly load = cachedBy((superflex: boolean) =>
    this.http.get<KtcPlayer[]>(`assets/ktc/players-${superflex ? "superflex" : "1qb"}.json`).pipe(
      retry({ count: 2, delay: 1000 }),
      map((players) => {
        if (!players?.length) throw new Error("KTC list is empty");
        return players;
      }),
    ),
  );

  private readonly metadata$ = this.http
    .get<{ generatedAt: string }>("assets/ktc/metadata.json")
    .pipe(
      map((data) => (data?.generatedAt && typeof data.generatedAt === "string" ? data : null)),
      catchError(() => of(null)),
      shareReplay(1),
    );

  fetchPlayers(superflex = false): Observable<KtcPlayer[]> {
    return this.load(superflex).pipe(catchError(() => of([])));
  }

  fetchMetadata(): Observable<{ generatedAt: string } | null> {
    return this.metadata$;
  }

  computeTeamRating(players: TeamViewPlayer[], ktcAvailable = false): TeamViewRating {
    const positionScores: TeamViewRating["positionScores"] = { QB: 0, RB: 0, WR: 0, TE: 0 };
    const ktcUnavailable = !ktcAvailable;
    let combinedScore = 0;

    for (const player of players) {
      const score = player.ktcValue ?? 0;
      combinedScore += score;
      if (player.position === "QB") positionScores.QB += score;
      else if (player.position === "RB") positionScores.RB += score;
      else if (player.position === "WR") positionScores.WR += score;
      else if (player.position === "TE") positionScores.TE += score;
    }

    return {
      combinedScore,
      positionScores,
      playerCount: players.length,
      source: ktcUnavailable ? "sleeper-fallback" : "ktc",
      ktcUnavailable,
    };
  }
}
