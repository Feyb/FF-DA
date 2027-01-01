import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { Observable, map } from "rxjs";
import { FantasyCalcPlayer } from "../../models";
import { assetList, cachedBy, liveFirst } from "../../utils/live-data.util";

const FC_API_URL = "https://api.fantasycalc.com/values/current";
export interface FantasyCalcApiEntry {
  player?: { name?: string; sleeperId?: string | null; position?: string | null };
  value?: number;
  overallRank?: number;
  positionRank?: number;
  trend30Day?: number;
  redraftValue?: number;
  combinedValue?: number;
  maybeMovingStandardDeviation?: number;
}

const num = (v: unknown): number | null => (typeof v === "number" ? v : null);

/** Keep in sync with `mapPlayers()` in scripts/fetch-fantasycalc.mjs. */
export function mapFantasyCalcEntries(entries: unknown): FantasyCalcPlayer[] {
  if (!Array.isArray(entries)) return [];
  return (entries as FantasyCalcApiEntry[])
    .filter((e) => !!e?.player?.name && typeof e.value === "number")
    .map((e) => ({
      playerName: e.player!.name!,
      sleeperId: e.player!.sleeperId ?? null,
      position: e.player!.position ?? "",
      value: e.value!,
      overallRank: num(e.overallRank),
      positionRank: num(e.positionRank),
      trend30Day: num(e.trend30Day),
      redraftValue: num(e.redraftValue),
      combinedValue: num(e.combinedValue),
      stdev: num(e.maybeMovingStandardDeviation),
    }));
}

export type FantasyCalcFormat =
  | "1qb-dynasty"
  | "superflex-dynasty"
  | "1qb-redraft"
  | "superflex-redraft";

@Injectable({ providedIn: "root" })
export class FantasyCalcService {
  private readonly http = inject(HttpClient);

  readonly getValues = cachedBy((format: FantasyCalcFormat) =>
    liveFirst([() => this.fetchLive(format)], () =>
      assetList<FantasyCalcPlayer>(this.http, `assets/fantasycalc/values-${format}.json`),
    ),
  );

  private fetchLive(format: FantasyCalcFormat): Observable<FantasyCalcPlayer[]> {
    const params = {
      isDynasty: format.endsWith("dynasty"),
      numQbs: format.startsWith("superflex") ? 2 : 1,
      numTeams: 12,
      ppr: 0.5,
    };
    return this.http.get<unknown>(FC_API_URL, { params }).pipe(map(mapFantasyCalcEntries));
  }
}
