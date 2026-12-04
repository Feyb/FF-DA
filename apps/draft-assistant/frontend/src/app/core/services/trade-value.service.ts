import { inject, Injectable } from "@angular/core";
import { firstValueFrom } from "rxjs";
import { FantasyCalcService } from "../adapters/fantasycalc/fantasycalc.service";
import {
  DraftPlayerRow,
  FantasyCalcPlayer,
  League,
  LeagueRoster,
  SleeperTradedPick,
} from "../models";
import type { OwnedPick, TradeAsset } from "../models/trade.models";
import { lineupScore } from "../../features/trades/trade-engine.util";
import { PlayerNormalizationService } from "./player-normalization.service";

/**
 * Consensus Trade Value (REQ-TR-02/03): one cross-positional scale (#1 asset of
 * each source = 10000) covering players and draft picks.
 *
 * ConsensusAggregatorService is deliberately NOT used: it z-scores within
 * position, so it cannot compare a QB to a WR and has no picks.
 */

export const SOURCE_WEIGHTS = { fc: 0.35, ktc: 0.35, flock: 0.15, fp: 0.15 } as const;
export type TradeValueSource = keyof typeof SOURCE_WEIGHTS;
export type PickTier = "Early" | "Mid" | "Late";

/** Sleeper `league.settings.type`: 0 redraft, 1 keeper, 2 dynasty. */
export function isRedraftLeague(league: Pick<League, "settings">): boolean {
  return Number(league.settings?.["type"] ?? 0) === 0;
}

/** Linear rescale so the source's #1 asset = 10000. */
export function rescaleTo10k(value: number, max: number): number {
  if (!(max > 0) || !(value > 0)) return 0;
  return (value * 10000) / max;
}

/**
 * Weighted mean of the available (already rescaled) source values, with the
 * weights renormalised over the sources present. No source → 0 (not tradeable).
 */
export function blendDynastyValue(
  values: Partial<Record<TradeValueSource, number | null>>,
): number {
  let sum = 0;
  let weight = 0;
  for (const key of Object.keys(SOURCE_WEIGHTS) as TradeValueSource[]) {
    const v = values[key];
    if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) continue;
    sum += v * SOURCE_WEIGHTS[key];
    weight += SOURCE_WEIGHTS[key];
  }
  return weight > 0 ? sum / weight : 0;
}

/**
 * Rank → value curve from a value list (sorted desc inside). Fractional ranks are
 * interpolated; ranks past the end get the last value.
 */
export function buildRankToValueCurve(values: readonly number[]): (rank: number) => number {
  const sorted = values.filter((v) => v > 0).sort((a, b) => b - a);
  return (rank: number): number => {
    if (sorted.length === 0 || !(rank >= 1)) return 0;
    const idx = rank - 1;
    if (idx >= sorted.length - 1) return sorted[sorted.length - 1];
    const lo = Math.floor(idx);
    const frac = idx - lo;
    return sorted[lo] + (sorted[lo + 1] - sorted[lo]) * frac;
  };
}

export interface ParsedFcPick {
  season: string;
  round: number;
  tier: PickTier | null;
}

/**
 * Parse a FantasyCalc PICK entry. Handles "2027 1st" / "2026 Early 1st" style
 * names, "2026 Pick 1.05" slot names (bucketed into Early/Mid/Late) and the
 * generic `FP_{season}_{round}` sleeperId.
 */
export function parseFcPickEntry(
  entry: Pick<FantasyCalcPlayer, "playerName" | "sleeperId">,
): ParsedFcPick | null {
  const name = entry.playerName.trim();
  const tiered = /^(\d{4})\s+(?:(Early|Mid|Late)\s+)?(\d+)(?:st|nd|rd|th)\b/i.exec(name);
  if (tiered) {
    const tier = tiered[2]
      ? ((tiered[2][0].toUpperCase() + tiered[2].slice(1).toLowerCase()) as PickTier)
      : null;
    return { season: tiered[1], round: Number(tiered[3]), tier };
  }
  const slot = /^(\d{4})\s+(?:Pick|Round)\s+(\d+)\.(\d+)/i.exec(name);
  if (slot) {
    const pickNo = Number(slot[3]);
    const tier: PickTier = pickNo <= 4 ? "Early" : pickNo <= 8 ? "Mid" : "Late";
    return { season: slot[1], round: Number(slot[2]), tier };
  }
  const generic = /^FP_(\d{4})_(\d+)$/.exec(entry.sleeperId ?? "");
  if (generic) return { season: generic[1], round: Number(generic[2]), tier: null };
  return null;
}

const pickKey = (season: string, round: number, tier: PickTier | null): string =>
  `${season}:${round}:${tier ?? "any"}`;

/** Map `season:round:tier|any` → mean raw FC value. */
export function buildPickValueTable(fcEntries: readonly FantasyCalcPlayer[]): Map<string, number> {
  const acc = new Map<string, { sum: number; n: number }>();
  for (const e of fcEntries) {
    if (e.position !== "PICK") continue;
    const parsed = parseFcPickEntry(e);
    if (!parsed) continue;
    const key = pickKey(parsed.season, parsed.round, parsed.tier);
    const cur = acc.get(key) ?? { sum: 0, n: 0 };
    acc.set(key, { sum: cur.sum + e.value, n: cur.n + 1 });
  }
  return new Map([...acc].map(([k, { sum, n }]) => [k, sum / n]));
}

/**
 * Value for a pick. Tiered (next season): exact tier → generic → mean of tiers.
 * Generic (later seasons): generic → Mid → mean of tiers. Unknown → 0.
 */
export function resolvePickValue(
  table: ReadonlyMap<string, number>,
  season: string,
  round: number,
  tier: PickTier | null,
): number {
  const get = (t: PickTier | null) => table.get(pickKey(season, round, t));
  const tiers = (["Early", "Mid", "Late"] as const)
    .map((t) => get(t))
    .filter((v): v is number => v !== undefined);
  const mean = tiers.length ? tiers.reduce((s, v) => s + v, 0) / tiers.length : undefined;
  const value = tier ? (get(tier) ?? get(null) ?? mean) : (get(null) ?? get("Mid") ?? mean);
  return value ?? 0;
}

/**
 * Early/Mid/Late from the original owner's standing (1 = strongest):
 * bottom third → Early, middle → Mid, top third → Late.
 */
export function pickTierForStanding(rank: number, teamCount: number): PickTier {
  if (teamCount <= 0) return "Mid";
  const p = rank - 1;
  if (p < teamCount / 3) return "Late";
  if (p >= (2 * teamCount) / 3) return "Early";
  return "Mid";
}

/**
 * Seasons whose picks are tradeable: three seasons starting with the current
 * league season while its draft hasn't happened (pre_draft/drafting), otherwise
 * starting next season.
 */
export function pickSeasons(league: Pick<League, "season" | "status">): string[] {
  const base = Number(league.season);
  const start = league.status === "pre_draft" || league.status === "drafting" ? base : base + 1;
  return [start, start + 1, start + 2].map(String);
}

/** Rookie-draft rounds from `league.settings.draft_rounds` (default 4). */
export function draftRounds(league: Pick<League, "settings">): number {
  const n = Number(league.settings?.["draft_rounds"]);
  return Number.isFinite(n) && n > 0 ? n : 4;
}

/**
 * Who owns every pick: each roster starts with its own picks, then Sleeper's
 * league traded_picks move ownership (`roster_id` = original, `owner_id` = holder).
 */
export function buildOwnedPicks(
  rosterIds: readonly number[],
  tradedPicks: readonly SleeperTradedPick[],
  seasons: readonly string[],
  rounds: number,
): Map<number, OwnedPick[]> {
  const ownerOf = new Map<string, number>();
  for (const t of tradedPicks) {
    ownerOf.set(`${t.season}:${t.round}:${t.roster_id}`, t.owner_id);
  }
  const owned = new Map<number, OwnedPick[]>(rosterIds.map((id) => [id, []]));
  for (const season of seasons) {
    for (let round = 1; round <= rounds; round++) {
      for (const original of rosterIds) {
        const owner = ownerOf.get(`${season}:${round}:${original}`) ?? original;
        owned.get(owner)?.push({ season, round, originalRosterId: original });
      }
    }
  }
  return owned;
}

const ordinal = (n: number): string => {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`;
};

export function pickAssetId(pick: OwnedPick): string {
  return `pick:${pick.season}:${pick.round}:${pick.originalRosterId}`;
}

export function pickDisplayName(pick: OwnedPick, tier: PickTier | null): string {
  return `${pick.season} ${tier ? `${tier} ` : ""}${ordinal(pick.round)}`;
}

export interface TradeValueInput {
  rows: readonly DraftPlayerRow[];
  fcDynasty: readonly FantasyCalcPlayer[];
  /** sleeperId → FC entry; built by FantasyCalcService. */
  fcBySleeperId: ReadonlyMap<string, FantasyCalcPlayer>;
  fcByName: ReadonlyMap<string, FantasyCalcPlayer>;
  normalizeName: (name: string) => string;
  rosters: readonly LeagueRoster[];
  rosterPositions: readonly string[];
  /** Owned picks per roster; empty for redraft leagues. */
  ownedPicks: ReadonlyMap<number, OwnedPick[]>;
  pickSeasons: readonly string[];
}

export interface TradeValueMap {
  assets: Map<string, TradeAsset>;
  /** rosterId → standing (1 = strongest by contend lineup score). */
  standings: Map<number, number>;
  /** Pick asset id → roster id that currently owns it. */
  pickOwners: Map<string, number>;
}

/** Pure assembly of the value map (players first, standings, then picks). */
export function buildTradeValueMap(input: TradeValueInput): TradeValueMap {
  const fcPlayers = input.fcDynasty.filter((p) => p.position !== "PICK");
  const fcMax = Math.max(0, ...fcPlayers.map((p) => p.value));
  const fcRedraftMax = Math.max(0, ...fcPlayers.map((p) => p.redraftValue ?? 0));
  const ktcMax = Math.max(0, ...input.rows.map((r) => r.ktcValue ?? 0));
  const curve = buildRankToValueCurve(fcPlayers.map((p) => p.value));
  const curveMax = curve(1);

  const assets = new Map<string, TradeAsset>();
  for (const row of input.rows) {
    const fc =
      input.fcBySleeperId.get(row.playerId) ??
      input.fcByName.get(input.normalizeName(row.fullName));
    const dynastyValue = blendDynastyValue({
      fc: fc ? rescaleTo10k(fc.value, fcMax) : null,
      ktc: row.ktcValue !== null ? rescaleTo10k(row.ktcValue, ktcMax) : null,
      flock: row.averageRank !== null ? rescaleTo10k(curve(row.averageRank), curveMax) : null,
      fp: row.fpAdpRank !== null ? rescaleTo10k(curve(row.fpAdpRank), curveMax) : null,
    });
    const fcRedraft = fc?.redraftValue ?? null;
    const redraftValue =
      fcRedraft !== null && fcRedraft > 0 ? rescaleTo10k(fcRedraft, fcRedraftMax) : dynastyValue;
    if (dynastyValue <= 0 && redraftValue <= 0) continue;
    assets.set(row.playerId, {
      id: row.playerId,
      kind: "player",
      name: row.fullName,
      position: row.position,
      age: row.age,
      dynastyValue,
      redraftValue,
    });
  }

  const scores = input.rosters.map((roster) => ({
    rosterId: roster.roster_id,
    score: lineupScore(
      (roster.players ?? []).map((id) => assets.get(id)).filter((a): a is TradeAsset => !!a),
      input.rosterPositions,
      "redraftValue",
    ),
  }));
  const standings = new Map(
    scores.sort((a, b) => b.score - a.score).map((s, i) => [s.rosterId, i + 1]),
  );

  const pickTable = buildPickValueTable(input.fcDynasty);
  const nextSeason = input.pickSeasons[0];
  const pickOwners = new Map<string, number>();
  for (const [owner, picks] of input.ownedPicks) {
    for (const pick of picks) {
      const rank = standings.get(pick.originalRosterId);
      const tier =
        pick.season === nextSeason && rank !== undefined
          ? pickTierForStanding(rank, input.rosters.length)
          : null;
      const raw = resolvePickValue(pickTable, pick.season, pick.round, tier);
      const dynastyValue = rescaleTo10k(raw, fcMax);
      if (dynastyValue <= 0) continue;
      const id = pickAssetId(pick);
      pickOwners.set(id, owner);
      assets.set(id, {
        id,
        kind: "pick",
        name: pickDisplayName(pick, tier),
        position: "PICK",
        age: null,
        dynastyValue,
        redraftValue: 0,
        season: pick.season,
        round: pick.round,
      });
    }
  }

  return { assets, standings, pickOwners };
}

@Injectable({ providedIn: "root" })
export class TradeValueService {
  private readonly playerNormalization = inject(PlayerNormalizationService);
  private readonly fcService = inject(FantasyCalcService);

  /**
   * Fetch sources (format-aware) and build the Consensus Trade Value map for a
   * league. Picks are skipped for redraft leagues.
   */
  async buildValueMap(input: {
    league: League;
    rosters: LeagueRoster[];
    tradedPicks: SleeperTradedPick[];
  }): Promise<TradeValueMap> {
    const { league, rosters } = input;
    const isSuperflex = (league.roster_positions ?? []).includes("SUPER_FLEX");
    const redraft = isRedraftLeague(league);
    const [rows, fcDynasty] = await Promise.all([
      this.playerNormalization.buildPlayerRows({
        format: { isSuperflex, isRookie: false },
        season: Number(league.season),
        sources: ["ktc", "flock", "fpAdp"],
      }),
      firstValueFrom(this.fcService.getValues(isSuperflex ? "superflex-dynasty" : "1qb-dynasty")),
    ]);

    const seasons = pickSeasons(league);
    const ownedPicks = redraft
      ? new Map<number, OwnedPick[]>()
      : buildOwnedPicks(
          rosters.map((r) => r.roster_id),
          input.tradedPicks,
          seasons,
          draftRounds(league),
        );

    return buildTradeValueMap({
      rows,
      fcDynasty,
      fcBySleeperId: this.fcService.buildSleeperIdLookup(fcDynasty),
      fcByName: this.fcService.buildNameLookup(fcDynasty),
      normalizeName: (n) => this.fcService.normalizeName(n),
      rosters,
      rosterPositions: league.roster_positions ?? [],
      ownedPicks,
      pickSeasons: seasons,
    });
  }
}
