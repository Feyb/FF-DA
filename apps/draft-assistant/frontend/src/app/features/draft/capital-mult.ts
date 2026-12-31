/**
 * Hit rates behind the numbers: WR top 24, round 1 25 % vs. round 3 7 % (FantasyPros, 2019 to
 * 2025); RB round 1 67 % vs. round 3 18 % (Razzball, Peter Howard); every rookie top-12 TE since
 * 2015 came from rounds 1 and 2 (FantasyLife); QBs drafted after day 1 rarely start early.
 */

export type NflPosition = "QB" | "RB" | "WR" | "TE";

/** 8 = undrafted free agent. */
export type NflDraftRound = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const NFL_CAPITAL_MULT: Record<NflPosition, Record<NflDraftRound, number>> = {
  WR: { 1: 1.25, 2: 1.15, 3: 0.95, 4: 0.85, 5: 0.75, 6: 0.72, 7: 0.7, 8: 0.7 },
  RB: { 1: 1.25, 2: 1.12, 3: 0.9, 4: 0.75, 5: 0.75, 6: 0.72, 7: 0.7, 8: 0.7 },
  TE: { 1: 1.25, 2: 1.1, 3: 0.85, 4: 0.78, 5: 0.72, 6: 0.7, 7: 0.7, 8: 0.7 },
  QB: { 1: 1.3, 2: 1.0, 3: 0.8, 4: 0.72, 5: 0.7, 6: 0.7, 7: 0.7, 8: 0.7 },
};

export function getCapitalMult(
  position: string,
  nflRound: number | null,
  yearsExp: number | null,
): number {
  if (yearsExp !== null && yearsExp > 2) return 1.0;
  if (nflRound === null) return 1.0;

  const table = NFL_CAPITAL_MULT[position as NflPosition];
  if (!table) return 1.0;

  const round = Math.min(8, Math.max(1, Math.round(nflRound))) as NflDraftRound;
  return table[round] ?? 1.0;
}
