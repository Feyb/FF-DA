import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { map } from "rxjs";
import { FantasyProsPlayer } from "../../models";
import { assetList, cachedBy } from "../../utils/live-data.util";

export type FantasyProsList = "1qb" | "superflex" | "rookie" | "redraft";

const MAX_AGE_MS = 365 * 86_400_000;

// Checked here and not in the sync, because a failing sync keeps an old file.
const isCurrent = (list: readonly FantasyProsPlayer[]): boolean =>
  list.length > 0 && Date.now() - Date.parse(list[0].date) <= MAX_AGE_MS;

@Injectable({ providedIn: "root" })
export class FantasyProsService {
  private readonly http = inject(HttpClient);

  readonly getRankings = cachedBy((list: FantasyProsList) =>
    assetList<FantasyProsPlayer>(this.http, `assets/fantasypros/players-${list}.json`).pipe(
      map((players) => (isCurrent(players) ? players : [])),
    ),
  );
}
