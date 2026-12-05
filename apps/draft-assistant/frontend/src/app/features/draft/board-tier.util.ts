/**
 * Board tiers — the tier headers and positional-tier badges on the draft board
 * player list (REQ-BT-01 to REQ-BT-06).
 *
 * Tiers are derived from the SAME score that orders the list, inside the ACTIVE
 * pool only (undrafted players that pass the board's filters — rookies only in a
 * rookie draft). That guarantees:
 *   - the first undrafted row is always Tier 1,
 *   - tiers never go back up while scrolling down (monotonic),
 *   - one scale for every position (no mixing of Flock positional / overall /
 *     rookie tiers, which produced "Tier 14 → 13 → 11 → 9 → 14").
 *
 * Positional tiers (e.g. "WR T1") are Jenks breaks per position over the same
 * score, and `lastInPosTier` flags a positional tier drop coming up.
 */
import { computeTierCliff } from "./tier-cliff.util";

export interface BoardTierRow {
  playerId: string;
  position: string;
  /** Score the list is sorted by (higher = better); null = un-tiered. */
  score: number | null;
}

export interface BoardTierInfo {
  /** Overall board tier, 1 = best; monotonic in display order. */
  tier: number;
  /** Tier inside the player's position, 1 = best. */
  posTier: number;
  /** True when this player is the only one left in their positional tier. */
  lastInPosTier: boolean;
}

/** Only the top of the pool is tiered; deeper players are "Un-tiered". */
export const BOARD_TIER_POOL_LIMIT = 150;

/** Overall tier count: ~1 tier per 8 players, 3–15 tiers. */
export function boardTierCount(n: number): number {
  return Math.max(1, Math.min(15, Math.max(3, Math.ceil(n / 8)), n));
}

/** Positional tier count: ~1 tier per 5 players, 2–8 tiers. */
export function positionalTierCount(n: number): number {
  return Math.max(1, Math.min(8, Math.max(2, Math.ceil(n / 5)), n));
}

/**
 * Compute board tiers for undrafted rows given in DISPLAY order.
 * Rows without a score (or beyond BOARD_TIER_POOL_LIMIT scored rows) get no entry.
 */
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
  const overall = computeTierCliff(
    scored.map((r) => ({
      playerId: r.playerId,
      position: "ALL",
      baseValue: r.score,
      pAvailAtNext: null,
    })),
    { tierCount: boardTierCount },
  ).tierByPlayer;

  // Positional Jenks over the same score.
  const positional = computeTierCliff(
    scored.map((r) => ({
      playerId: r.playerId,
      position: r.position,
      baseValue: r.score,
      pAvailAtNext: null,
    })),
    { tierCount: positionalTierCount },
  ).tierByPlayer;

  const posTierSize = new Map<string, number>();
  for (const r of scored) {
    const key = `${r.position}:${positional.get(r.playerId)?.tier ?? 0}`;
    posTierSize.set(key, (posTierSize.get(key) ?? 0) + 1);
  }

  // Walk display order and never let the tier go back up (the sort can differ
  // slightly from pure score order when tie-breaks apply).
  let running = 1;
  for (const r of scored) {
    const raw = overall.get(r.playerId)?.tier ?? running;
    running = Math.max(running, raw);
    const posTier = positional.get(r.playerId)?.tier ?? 1;
    out.set(r.playerId, {
      tier: running,
      posTier,
      lastInPosTier: (posTierSize.get(`${r.position}:${posTier}`) ?? 0) === 1,
    });
  }

  // Renumber so the first undrafted row is Tier 1 and labels are contiguous.
  const seen = [...new Set([...out.values()].map((v) => v.tier))].sort((a, b) => a - b);
  const renumber = new Map(seen.map((t, i) => [t, i + 1]));
  for (const info of out.values()) info.tier = renumber.get(info.tier) ?? info.tier;
  return out;
}
