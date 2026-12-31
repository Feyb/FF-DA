/**
 * Natural tiers: groups players within a position by value with Jenks natural
 * breaks. 1 = best tier.
 */

export interface TierInput {
  playerId: string;
  position: string;
  value: number | null;
}

/**
 * Compute Jenks natural breaks on a sorted ascending array of values.
 * Standard 1-D dynamic programming — O(N^2 K) but K and N stay small per
 * position (max ~50 ranked players, K = 5–8 tiers), so well under 5 ms.
 *
 * Returns the index of each break point in the sorted array, length numClasses-1.
 * Implementation adapted from Jenks (1967) and Slocum's textbook treatment.
 */
function jenksBreaks(sortedAsc: number[], numClasses: number): number[] {
  const n = sortedAsc.length;
  if (numClasses <= 1 || n <= numClasses) return [];

  const lowerClassLimits: number[][] = Array.from({ length: n + 1 }, () =>
    Array.from<number>({ length: numClasses + 1 }).fill(0),
  );
  const variance: number[][] = Array.from({ length: n + 1 }, () =>
    Array.from<number>({ length: numClasses + 1 }).fill(Infinity),
  );

  for (let i = 1; i <= numClasses; i++) {
    lowerClassLimits[1][i] = 1;
    variance[1][i] = 0;
    for (let j = 2; j <= n; j++) variance[j][i] = Infinity;
  }

  for (let l = 2; l <= n; l++) {
    let sum = 0;
    let sumSquares = 0;
    let w = 0;
    for (let m = 1; m <= l; m++) {
      const lowerClassLimit = l - m + 1;
      const value = sortedAsc[lowerClassLimit - 1];
      w += 1;
      sum += value;
      sumSquares += value * value;
      const v = sumSquares - (sum * sum) / w;
      const i4 = lowerClassLimit - 1;
      if (i4 !== 0) {
        for (let j = 2; j <= numClasses; j++) {
          if (variance[l][j] >= v + variance[i4][j - 1]) {
            lowerClassLimits[l][j] = lowerClassLimit;
            variance[l][j] = v + variance[i4][j - 1];
          }
        }
      }
    }
    lowerClassLimits[l][1] = 1;
    variance[l][1] = sumSquares - (sum * sum) / w;
  }

  const breaks: number[] = [];
  let k = n;
  for (let j = numClasses; j >= 2; j--) {
    const idx = lowerClassLimits[k][j] - 1;
    breaks.push(idx);
    k = idx;
  }
  return breaks.reverse();
}

/**
 * Pick a tier count for a position based on roster size.
 * 6 tiers covers most fantasy-relevant pools; small pools get fewer tiers.
 */
function chooseTierCount(n: number): number {
  if (n <= 4) return Math.max(1, n);
  if (n <= 12) return 4;
  if (n <= 30) return 6;
  return 8;
}

/** playerId → tier within the player's position. Players without a value have none. */
export function naturalTiers(
  players: readonly TierInput[],
  options: { tierCount?: (positionSize: number) => number } = {},
): Map<string, number> {
  const tierByPlayer = new Map<string, number>();

  // Group by position.
  const byPos = new Map<string, TierInput[]>();
  for (const p of players) {
    if (p.value === null || !Number.isFinite(p.value)) continue;
    const arr = byPos.get(p.position) ?? [];
    arr.push(p);
    byPos.set(p.position, arr);
  }

  for (const [, posPlayers] of byPos) {
    const sortedDesc = [...posPlayers].sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
    const valuesAsc = sortedDesc.map((p) => p.value as number).sort((a, b) => a - b);

    // Jenks returns [] when n <= numClasses, so clamp requested tiers to
    // the pool size — with n players and n tiers, each player is its own tier.
    const rawRequested = (options.tierCount ?? chooseTierCount)(sortedDesc.length);
    const requested = Math.max(1, Math.floor(isFinite(rawRequested) ? rawRequested : 1));
    const tierCount = Math.min(requested, sortedDesc.length);
    const breakIdxs = jenksBreaks(valuesAsc, tierCount);

    // breakIdxs are indices in the ascending-sorted array; convert to
    // value thresholds and assign tiers in descending order.
    const ascThresholds = breakIdxs.map((i) => valuesAsc[i]);
    // tier 1 = highest value. Walk sortedDesc and assign by which
    // ascending-threshold band the value falls into (from the top).
    const fallbackOneTierPerPlayer = ascThresholds.length === 0 && tierCount > 1;
    for (let i = 0; i < sortedDesc.length; i++) {
      const p = sortedDesc[i];
      const v = p.value as number;
      let descTier: number;
      if (fallbackOneTierPerPlayer) {
        // Degenerate case: Jenks had no breaks (n <= tierCount). Give each
        // player its own tier in descending value order.
        descTier = Math.min(i + 1, tierCount);
      } else {
        // ascThresholds has tierCount-1 entries (lower bound of each band
        // above the lowest). Count how many thresholds v meets or exceeds —
        // that is the ascending-band index (0 = lowest band, tierCount-1 = top).
        let matched = 0;
        for (let k = 0; k < ascThresholds.length; k++) {
          if (v >= ascThresholds[k]) matched = k + 1;
          else break;
        }
        // Convert ascending-band index to descending tier label
        // (matched = tierCount-1 = highest band → descTier 1 = best).
        descTier = tierCount - matched;
      }
      tierByPlayer.set(p.playerId, descTier);
    }
  }

  return tierByPlayer;
}

export const __test__ = { jenksBreaks };
