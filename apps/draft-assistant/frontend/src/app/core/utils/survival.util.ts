/**
 * The formula and the Monte Carlo worker must use the same hazard per pick. Everything is
 * conditional on the player still being available now.
 */

export interface ExpectedPick {
  mean: number;
  std: number;
}

/** A real ADP list has far more players than this; fewer means the source is broken. */
export const MIN_ADP_PLAYERS = 24;

const HALF_LOG_2PI = 0.5 * Math.log(2 * Math.PI);

/** Stays accurate far into the tail (relative error below 2e-7 before logs). */
function logUpperTail(z: number): number {
  if (z > 6) {
    const i = 1 / (z * z);
    return -0.5 * z * z - HALF_LOG_2PI - Math.log(z) + Math.log(1 - i + 3 * i * i - 15 * i * i * i);
  }
  // Complementary error function, Numerical Recipes (Chebyshev fit).
  const x = Math.abs(z) / Math.SQRT2;
  const t = 1 / (1 + 0.5 * x);
  const erfc =
    t *
    Math.exp(
      -x * x -
        1.26551223 +
        t *
          (1.00002368 +
            t *
              (0.37409196 +
                t *
                  (0.09678418 +
                    t *
                      (-0.18628806 +
                        t *
                          (0.27886807 +
                            t *
                              (-1.13520398 +
                                t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))),
    );
  return Math.log(z >= 0 ? erfc / 2 : 1 - erfc / 2);
}

export function estimateSigma(adpMean: number): number {
  if (!Number.isFinite(adpMean) || adpMean <= 0) return 12;
  if (adpMean <= 24) return Math.max(1.5, adpMean / 8);
  if (adpMean <= 100) return Math.max(3, adpMean / 6);
  return Math.max(5, adpMean / 4);
}

export function pickHazard(pickNo: number, { mean, std }: ExpectedPick): number {
  const before = logUpperTail((pickNo - 0.5 - mean) / std);
  const after = logUpperTail((pickNo + 0.5 - mean) / std);
  return Math.max(0, before - after);
}

export interface HazardFactors {
  /** For all picks: a position run. */
  hazardFactor?: number;
  /** One per pick: the habits of the manager who owns it. */
  habitFactors?: readonly number[];
}

/** The hazard of each of these picks. */
export function pickHazards(
  expected: ExpectedPick,
  pickNumbers: readonly number[],
  { hazardFactor = 1, habitFactors }: HazardFactors = {},
): number[] {
  return pickNumbers.map(
    (n, i) => pickHazard(n, expected) * hazardFactor * (habitFactors?.[i] ?? 1),
  );
}

export function pStillAvailable(
  expected: ExpectedPick,
  pickNumbers: readonly number[],
  factors?: HazardFactors,
): number {
  return Math.exp(-pickHazards(expected, pickNumbers, factors).reduce((sum, h) => sum + h, 0));
}
