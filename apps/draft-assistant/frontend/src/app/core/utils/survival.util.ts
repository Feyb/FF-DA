/**
 * The formula and the Monte Carlo worker must use the same hazard per pick. Everything is
 * conditional on the player still being available now.
 * Measured on finished drafts: docs/adr/0013-survival-odds-fit-real-drafts.md
 */

export interface ExpectedPick {
  mean: number;
}

/** A real ADP list has far more players than this; fewer means the source is broken. */
export const MIN_ADP_PLAYERS = 24;

/** Log of the chance that a player with this ADP is still there after `pickNo` (logistic). */
function logStillThere(pickNo: number, mean: number): number {
  const z = (pickNo - mean) / Math.sqrt(Math.max(1, mean));
  // Same as -log(1 + e^z), without overflow for players far past their ADP.
  return z > 0 ? -z - Math.log1p(Math.exp(-z)) : -Math.log1p(Math.exp(z));
}

export function pickHazard(pickNo: number, { mean }: ExpectedPick): number {
  return Math.max(0, logStillThere(pickNo - 0.5, mean) - logStillThere(pickNo + 0.5, mean));
}

export interface HazardFactors {
  /** For all picks: a position run. */
  hazardFactor?: number;
  /** One per pick: the habits of the manager who owns it. */
  habitFactors?: readonly number[];
}

export function pickHazards(
  expected: ExpectedPick,
  pickNumbers: readonly number[],
  { hazardFactor = 1, habitFactors }: HazardFactors = {},
): number[] {
  return pickNumbers.map(
    (n, i) => pickHazard(n, expected) * hazardFactor * (habitFactors?.[i] ?? 1),
  );
}

/**
 * The chance of each player to be there after these picks, in the order of `players`, who must be
 * everybody still available: each pick takes exactly one of them.
 */
export function survivalOdds(
  players: readonly (ExpectedPick & HazardFactors)[],
  pickNumbers: readonly number[],
): number[] {
  const hazards = players.map((player) => pickHazards(player, pickNumbers, player));
  const odds = players.map(() => 1);
  pickNumbers.forEach((_, pick) => {
    const total = odds.reduce((sum, p, i) => sum + p * hazards[i][pick], 0);
    if (total === 0) return;
    odds.forEach((p, i) => (odds[i] = p * Math.max(0, 1 - hazards[i][pick] / total)));
  });
  return odds;
}
