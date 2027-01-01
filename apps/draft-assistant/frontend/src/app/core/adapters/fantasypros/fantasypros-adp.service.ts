import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { FantasyProsPlayer } from "../../models";
import { assetList, cachedBy } from "../../utils/live-data.util";

@Injectable({ providedIn: "root" })
export class FantasyProsAdpService {
  private readonly http = inject(HttpClient);

  readonly getAdp = cachedBy((superflex: boolean) =>
    assetList<FantasyProsPlayer>(
      this.http,
      `assets/fantasypros/players-${superflex ? "superflex" : "1qb"}.json`,
    ),
  );
}
