/** A run raises the odds that players at the position are taken soon; it is no bonus itself. */

export const POSITION_RUN_WINDOW = 6;

export const EXPECTED_RUN_RATE: Readonly<Record<string, number>> = {
  WR: 0.42,
  RB: 0.32,
  QB: 0.14,
  TE: 0.12,
};

const HAZARD_PER_EXTRA_PICK = 0.15;
const MAX_EXTRA_HAZARD = 0.5;

export interface RecentPick {
  player_id: string;
  pick_no: number;
}

export function runHazardFactors(
  recentPicks: readonly RecentPick[],
  positionById: ReadonlyMap<string, string>,
  window = POSITION_RUN_WINDOW,
): Record<string, number> {
  const counts = countRecentPositionPicks(recentPicks, positionById, window);
  const out: Record<string, number> = {};
  for (const [position, count] of Object.entries(counts)) {
    const extra = Math.max(0, count - (EXPECTED_RUN_RATE[position] ?? 0) * window);
    out[position] = 1 + Math.min(MAX_EXTRA_HAZARD, extra * HAZARD_PER_EXTRA_PICK);
  }
  return out;
}

export function countRecentPositionPicks(
  recentPicks: readonly RecentPick[],
  playerIdToPos: ReadonlyMap<string, string>,
  window = POSITION_RUN_WINDOW,
): Record<string, number> {
  const recent = recentPicks
    .slice()
    .sort((a, b) => b.pick_no - a.pick_no)
    .slice(0, window);

  const counts: Record<string, number> = { QB: 0, RB: 0, WR: 0, TE: 0 };
  for (const pick of recent) {
    const pos = playerIdToPos.get(pick.player_id);
    if (typeof pos === "string" && pos in counts) counts[pos]++;
  }
  return counts;
}
