import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { map, Observable } from "rxjs";
import { cachedBy, liveFirst } from "../../utils/live-data.util";
import { MIN_ADP_PLAYERS } from "../../utils/survival.util";
import sleeperAdp from "./sleeper-adp-lists.json";
import { SleeperSeasonProjections, SleeperService } from "./sleeper.service";

/** Sleeper's names. The daily sync reads the same file. */
export type SleeperAdpList = keyof typeof sleeperAdp.lists;

const isAdp = (value: unknown): value is number =>
  typeof value === "number" && value > 0 && value < sleeperAdp.notDrafted;

type PlayerProjection = [playerId: string, stats: Record<string, unknown>];

function draftedPlayers(projections: SleeperSeasonProjections | null): PlayerProjection[] {
  return Object.entries(projections ?? {}).filter(
    (entry): entry is PlayerProjection =>
      !!entry[1] &&
      Object.entries(entry[1]).some(([stat, value]) => stat.startsWith("adp_") && isAdp(value)),
  );
}

@Injectable({ providedIn: "root" })
export class SleeperAdpService {
  private readonly http = inject(HttpClient);
  private readonly sleeper = inject(SleeperService);

  private readonly season = cachedBy((season: number) =>
    liveFirst([() => this.sleeper.getSeasonProjections(season).pipe(map(draftedPlayers))], () =>
      this.http
        .get<SleeperSeasonProjections>(`assets/sleeper-stats/adp-${season}.json`)
        .pipe(map(draftedPlayers)),
    ),
  );

  /** ADP by Sleeper player ID; empty when there is no usable list. */
  getAdp(season: number, list: SleeperAdpList): Observable<ReadonlyMap<string, number>> {
    return this.season(season).pipe(
      map((players) => {
        const adp = new Map<string, number>();
        for (const [playerId, stats] of players) {
          const value = stats[list];
          if (isAdp(value)) adp.set(playerId, value);
        }
        return adp.size < MIN_ADP_PLAYERS ? new Map() : adp;
      }),
    );
  }
}
