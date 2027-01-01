import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { FfcAdpPlayer } from "../../models";
import { assetList, cachedBy } from "../../utils/live-data.util";

export type FfcAdpFormat = "half-ppr" | "ppr" | "standard" | "superflex" | "dynasty" | "rookie";

@Injectable({ providedIn: "root" })
export class FfcAdpService {
  private readonly http = inject(HttpClient);

  readonly getAdp = cachedBy((format: FfcAdpFormat) =>
    assetList<FfcAdpPlayer>(this.http, `assets/ffc/adp-${format}-12team.json`),
  );
}
