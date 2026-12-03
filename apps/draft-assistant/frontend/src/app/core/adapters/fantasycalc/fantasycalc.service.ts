import { HttpClient } from "@angular/common/http";
import { inject, Injectable } from "@angular/core";
import { Observable, map, shareReplay } from "rxjs";
import { FantasyCalcPlayer } from "../../models";
import { liveFirst } from "../../utils/live-data.util";
import { normalizeName as normalizeNameUtil } from "../../utils/name-normalization.util";

// Values come live from the FantasyCalc API (CORS-open). The nightly asset
// (scripts/fetch-fantasycalc.mjs) is the fallback when the API is unreachable.
const FC_API_URL = "https://api.fantasycalc.com/values/current";
const FC_ASSET_1QB_DYNASTY = "assets/fantasycalc/values-1qb-dynasty.json";
const FC_ASSET_SF_DYNASTY = "assets/fantasycalc/values-superflex-dynasty.json";
const FC_ASSET_1QB_REDRAFT = "assets/fantasycalc/values-1qb-redraft.json";
const FC_ASSET_SF_REDRAFT = "assets/fantasycalc/values-superflex-redraft.json";

const FC_API_PARAMS: Record<FantasyCalcFormat, Record<string, string>> = {
  "1qb-dynasty": { isDynasty: "true", numQbs: "1", numTeams: "12", ppr: "0.5" },
  "superflex-dynasty": { isDynasty: "true", numQbs: "2", numTeams: "12", ppr: "0.5" },
  "1qb-redraft": { isDynasty: "false", numQbs: "1", numTeams: "12", ppr: "0.5" },
  "superflex-redraft": { isDynasty: "false", numQbs: "2", numTeams: "12", ppr: "0.5" },
};

/** Raw FantasyCalc API entry (only the fields we use). */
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

/** Same mapping as scripts/fetch-fantasycalc.mjs → mapPlayers(). */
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
  private readonly cache = new Map<FantasyCalcFormat, Observable<FantasyCalcPlayer[]>>();

  getValues(format: FantasyCalcFormat): Observable<FantasyCalcPlayer[]> {
    const cached = this.cache.get(format);
    if (cached) return cached;

    const live = () =>
      this.http
        .get<unknown>(FC_API_URL, { params: FC_API_PARAMS[format] })
        .pipe(map(mapFantasyCalcEntries));
    const asset = () =>
      this.http
        .get<FantasyCalcPlayer[]>(this.assetUrl(format))
        .pipe(map((players) => (Array.isArray(players) ? players : [])));

    const obs$ = liveFirst([live], asset).pipe(shareReplay({ bufferSize: 1, refCount: false }));

    this.cache.set(format, obs$);
    return obs$;
  }

  buildNameLookup(players: FantasyCalcPlayer[]): Map<string, FantasyCalcPlayer> {
    return new Map(players.map((p) => [this.normalizeName(p.playerName), p]));
  }

  /** Build a sleeperId -> player lookup; FC ships sleeperId for most active players. */
  buildSleeperIdLookup(players: FantasyCalcPlayer[]): Map<string, FantasyCalcPlayer> {
    const lookup = new Map<string, FantasyCalcPlayer>();
    for (const p of players) {
      if (p.sleeperId) lookup.set(p.sleeperId, p);
    }
    return lookup;
  }

  normalizeName(name: string): string {
    return normalizeNameUtil(name);
  }

  private assetUrl(format: FantasyCalcFormat): string {
    switch (format) {
      case "1qb-dynasty":
        return FC_ASSET_1QB_DYNASTY;
      case "superflex-dynasty":
        return FC_ASSET_SF_DYNASTY;
      case "1qb-redraft":
        return FC_ASSET_1QB_REDRAFT;
      case "superflex-redraft":
        return FC_ASSET_SF_REDRAFT;
    }
  }
}
