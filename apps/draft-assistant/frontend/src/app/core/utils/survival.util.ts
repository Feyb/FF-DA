/**
 * Survival model of the draft (REQ-WB-02): a player's draft position follows
 * Normal(ADP, sd). Everything is conditional on the player still being available
 * now. The formula and the Monte Carlo worker use the same hazard per pick.
 */

export interface ExpectedPick {
  /** Mean draft position (overall pick number). */
  mean: number;
  std: number;
}

const HALF_LOG_2PI = 0.5 * Math.log(2 * Math.PI);

/** ln(1 − Φ(z)), accurate far into the tail (relative error below 2e-7 before logs). */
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

/** Fallback sd when the ADP source has none: grows with ADP, slower in deep rounds. */
export function estimateSigma(adpMean: number): number {
  if (!Number.isFinite(adpMean) || adpMean <= 0) return 12;
  if (adpMean <= 24) return Math.max(1.5, adpMean / 8);
  if (adpMean <= 100) return Math.max(3, adpMean / 6);
  return Math.max(5, adpMean / 4);
}

/** Hazard of being taken with pick `pickNo`, given the player is available before it. */
export function pickHazard(pickNo: number, { mean, std }: ExpectedPick): number {
  const before = logUpperTail((pickNo - 0.5 - mean) / std);
  const after = logUpperTail((pickNo + 0.5 - mean) / std);
  return Math.max(0, before - after);
}

/**
 * Probability that a player who is available now survives the given picks.
 * `hazardFactor` > 1 when the player's position is on a run.
 */
export function pStillAvailable(
  expected: ExpectedPick,
  pickNumbers: readonly number[],
  hazardFactor = 1,
): number {
  let hazard = 0;
  for (const n of pickNumbers) hazard += pickHazard(n, expected);
  return Math.exp(-hazard * hazardFactor);
}
