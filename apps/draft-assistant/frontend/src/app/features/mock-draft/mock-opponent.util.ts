/** Opponents draw from the live prediction: docs/adr/0014-mock-opponents-use-the-live-prediction.md */
import { slotEligibility, solveLineup } from "../../core/utils/lineup-solver.util";

/** Very unlikely instead of impossible, so that a late pick always has somebody to take. */
const SPARE_FACTOR = 0.02;
const BACKUPS = 1;
/** A lineup has few spots for them, while running backs and receivers also fill the flex spots. */
const ONE_BACKUP_POSITIONS: readonly string[] = ["QB", "TE"];

export interface OpponentTeam {
  /** Starting spots, such as `["QB", "RB", "FLEX"]`. */
  lineup: readonly string[];
  /** The position of each player of the team. */
  positions: readonly string[];
  /** With the pick on the clock. */
  picksLeft: number;
}

const filledSpots = (lineup: readonly string[], positions: readonly string[]): number =>
  solveLineup(
    lineup,
    positions.map((position) => ({ position })),
  ).filter((player) => player !== null).length;

function isSpare(position: string, { lineup, positions }: OpponentTeam): boolean {
  if (!ONE_BACKUP_POSITIONS.includes(position)) return false;
  const starters = lineup.filter(
    (slot) => slot === position || (slot === "SUPER_FLEX" && position === "QB"),
  ).length;
  return positions.filter((p) => p === position).length >= starters + BACKUPS;
}

/**
 * Makes sure that a team ends with a full lineup and without a row of spare quarterbacks and tight
 * ends. Only for startup and redraft mocks; the live prediction does not know this rule.
 */
export function applySafetyRule(
  chances: ReadonlyMap<string, number>,
  positionById: ReadonlyMap<string, string>,
  team: OpponentTeam,
): Map<string, number> {
  const { lineup, positions, picksLeft } = team;
  const filled = filledSpots(lineup, positions);
  const openSpots = lineup.filter((slot) => slotEligibility(slot) !== null).length - filled;
  const factors = new Map<string, number>();
  for (const position of new Set(positionById.values())) {
    const fills = filledSpots(lineup, [...positions, position]) > filled;
    const allowed = fills || openSpots < picksLeft;
    factors.set(position, allowed ? (isSpare(position, team) ? SPARE_FACTOR : 1) : 0);
  }
  const weighted = new Map(
    [...chances].map(([id, chance]) => [id, chance * factors.get(positionById.get(id)!)!]),
  );
  return [...weighted.values()].some((weight) => weight > 0) ? weighted : new Map(chances);
}

/** The weights need not add up to 1. */
export function drawPlayer(
  weights: ReadonlyMap<string, number>,
  random: () => number,
): string | null {
  const open = [...weights].filter(([, weight]) => weight > 0);
  let left = random() * open.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [id, weight] of open) {
    left -= weight;
    if (left <= 0) return id;
  }
  return open.at(-1)?.[0] ?? null;
}
