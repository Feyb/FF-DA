/**
 * Tiers come from the score that orders the list, among the undrafted players shown. Mixing the
 * tiers of several sources gave headings such as "Tier 14, 13, 11, 9, 14".
 */
import { naturalTiers } from "./natural-tiers.util";

export interface BoardTierRow {
  playerId: string;
  position: string;
  score: number | null;
}

export interface BoardTierInfo {
  tier: number;
  posTier: number;
  lastInPosTier: boolean;
}

/** Only the top of the pool is tiered; deeper players are "Un-tiered". */
export const BOARD_TIER_POOL_LIMIT = 150;

export function boardTierCount(n: number): number {
  return Math.max(1, Math.min(15, Math.max(3, Math.ceil(n / 8)), n));
}

export function positionalTierCount(n: number): number {
  return Math.max(1, Math.min(8, Math.max(2, Math.ceil(n / 5)), n));
}

export function computeBoardTiers(
  displayOrder: readonly BoardTierRow[],
): Map<string, BoardTierInfo> {
  const scored = displayOrder
    .filter(
      (r): r is BoardTierRow & { score: number } => r.score !== null && Number.isFinite(r.score),
    )
    .slice(0, BOARD_TIER_POOL_LIMIT);
  const out = new Map<string, BoardTierInfo>();
  if (scored.length === 0) return out;

  // Overall Jenks on one pseudo-position so every position shares one scale.
  const overall = naturalTiers(
    scored.map((r) => ({
      playerId: r.playerId,
      position: "ALL",
      value: r.score,
    })),
    { tierCount: boardTierCount },
  );

  const positional = naturalTiers(
    scored.map((r) => ({
      playerId: r.playerId,
      position: r.position,
      value: r.score,
    })),
    { tierCount: positionalTierCount },
  );

  const posTierSize = new Map<string, number>();
  for (const r of scored) {
    const key = `${r.position}:${positional.get(r.playerId) ?? 0}`;
    posTierSize.set(key, (posTierSize.get(key) ?? 0) + 1);
  }

  // Walk display order and never let the tier go back up (the sort can differ
  // slightly from pure score order when tie-breaks apply).
  let running = 1;
  for (const r of scored) {
    const raw = overall.get(r.playerId) ?? running;
    running = Math.max(running, raw);
    const posTier = positional.get(r.playerId) ?? 1;
    out.set(r.playerId, {
      tier: running,
      posTier,
      lastInPosTier: (posTierSize.get(`${r.position}:${posTier}`) ?? 0) === 1,
    });
  }

  const seen = [...new Set([...out.values()].map((v) => v.tier))].sort((a, b) => a - b);
  const renumber = new Map(seen.map((t, i) => [t, i + 1]));
  for (const info of out.values()) info.tier = renumber.get(info.tier) ?? info.tier;
  return out;
}

export function valueTiers(
  players: readonly { playerId: string; value: number }[],
): Map<string, number> {
  const sorted = [...players].sort((a, b) => b.value - a.value);
  const tiers = naturalTiers(
    sorted
      .slice(0, BOARD_TIER_POOL_LIMIT)
      .map((p) => ({ playerId: p.playerId, position: "ALL", value: p.value })),
    { tierCount: boardTierCount },
  );
  const last = Math.max(0, ...tiers.values()) + 1;
  for (const p of sorted.slice(BOARD_TIER_POOL_LIMIT)) tiers.set(p.playerId, last);
  return tiers;
}

export function headingTiers(
  displayOrder: readonly { playerId: string; position: string }[],
  tierById: ReadonlyMap<string, number>,
): Map<string, BoardTierInfo> {
  const out = new Map<string, BoardTierInfo>();
  if (displayOrder.length === 0) return out;

  let running = tierById.get(displayOrder[0].playerId) ?? 1;
  const raw: { playerId: string; position: string; tier: number }[] = [];
  for (const r of displayOrder) {
    running = Math.max(running, tierById.get(r.playerId) ?? running);
    raw.push({ playerId: r.playerId, position: r.position, tier: running });
  }

  const overall = [...new Set(raw.map((r) => r.tier))].sort((a, b) => a - b);
  const overallRenumber = new Map(overall.map((t, i) => [t, i + 1]));
  const posTiers = new Map<string, number[]>();
  for (const r of raw) {
    const list = posTiers.get(r.position) ?? [];
    if (!list.includes(r.tier)) list.push(r.tier);
    posTiers.set(r.position, list);
  }
  const posTierSize = new Map<string, number>();
  for (const r of raw) {
    const key = `${r.position}:${r.tier}`;
    posTierSize.set(key, (posTierSize.get(key) ?? 0) + 1);
  }
  for (const r of raw) {
    const posList = (posTiers.get(r.position) ?? []).sort((a, b) => a - b);
    out.set(r.playerId, {
      tier: overallRenumber.get(r.tier) ?? 1,
      posTier: posList.indexOf(r.tier) + 1,
      lastInPosTier: (posTierSize.get(`${r.position}:${r.tier}`) ?? 0) === 1,
    });
  }
  return out;
}
