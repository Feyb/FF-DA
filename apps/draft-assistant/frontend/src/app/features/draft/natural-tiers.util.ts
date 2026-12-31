export interface TierInput {
  playerId: string;
  position: string;
  value: number | null;
}

/** Jenks natural breaks (1967) by dynamic programming. */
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

/** Six tiers cover most fantasy-relevant pools. */
function chooseTierCount(n: number): number {
  if (n <= 4) return Math.max(1, n);
  if (n <= 12) return 4;
  if (n <= 30) return 6;
  return 8;
}

export function naturalTiers(
  players: readonly TierInput[],
  options: { tierCount?: (positionSize: number) => number } = {},
): Map<string, number> {
  const tierByPlayer = new Map<string, number>();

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

    const ascThresholds = breakIdxs.map((i) => valuesAsc[i]);
    const fallbackOneTierPerPlayer = ascThresholds.length === 0 && tierCount > 1;
    for (let i = 0; i < sortedDesc.length; i++) {
      const p = sortedDesc[i];
      const v = p.value as number;
      let descTier: number;
      if (fallbackOneTierPerPlayer) {
        descTier = Math.min(i + 1, tierCount);
      } else {
        let matched = 0;
        for (let k = 0; k < ascThresholds.length; k++) {
          if (v >= ascThresholds[k]) matched = k + 1;
          else break;
        }
        // `matched` counts the bands from the bottom, tiers count from the top.
        descTier = tierCount - matched;
      }
      tierByPlayer.set(p.playerId, descTier);
    }
  }

  return tierByPlayer;
}

export const __test__ = { jenksBreaks };
