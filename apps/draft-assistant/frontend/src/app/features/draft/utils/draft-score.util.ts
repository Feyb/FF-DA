/**
 * The draft ranking, shared by the Draft page and the mock draft (REQ-TF-*, ADR 0005).
 *
 *   order       = overall tier, then draft score
 *   draft score = consensus value × roster need × (1 + waiting bonus)
 *
 * `prepareBoard` holds what does not change during a draft: values, expected
 * picks and tiers. `scoreBoard` adds what depends on the current pick.
 */
import type { DraftPlayerRow } from "../../../core/models";
import type { ConsensusAggregatorService } from "../../../core/services/consensus-aggregator.service";
import { estimateSigma, ExpectedPick, pStillAvailable } from "../../../core/utils/survival.util";
import {
  AVOID_WCS_FACTOR,
  blendMyRankBaseValues,
  MyRankingContext,
} from "../../my-rankings/my-rankings.util";
import { valueTiers } from "../board-tier.util";
import { type DraftMode, SOURCE_WEIGHTS } from "../config/mode-weights";
import { buildConsensusInputs } from "./wcs-pipeline.util";

export type { ExpectedPick } from "../../../core/utils/survival.util";

export interface ConsensusValue {
  baseValue: number | null;
  divergence: number | null;
}
type ValueMap = ReadonlyMap<string, ConsensusValue>;

export interface PreparedBoard {
  base: Map<string, ConsensusValue>;
  expected: Map<string, ExpectedPick>;
  /** True when there is no usable ADP list and the ranking order stands in for it. */
  adpFromRanking: boolean;
  /** Overall tier per player, 1 = best. Players without any value have none. */
  tiers: Map<string, number>;
}

export interface PlayerScore {
  score: number;
  /** 0 to MAX_WAITING_BONUS. */
  waitingBonus: number;
  /** Expected value of the best player at the position at the user's next pick. */
  valueIfWaiting: number | null;
  /** Null for drafted players and when the user has no later pick. */
  pAvailAtNext: number | null;
}

export const MAX_WAITING_BONUS = 0.15;
/** A real ADP list has far more players than this; fewer means the source is broken. */
const MIN_ADP_PLAYERS = 24;

const valueOf = (base: ValueMap, id: string): number | null => base.get(id)?.baseValue ?? null;

/** Half the relative value lost by waiting, between 0 and 15 % (REQ-WB-01). */
export function waitingBonus(valueNow: number, valueIfWaiting: number): number {
  if (valueNow <= 0) return 0;
  const loss = (0.5 * (valueNow - valueIfWaiting)) / valueNow;
  return Math.min(MAX_WAITING_BONUS, Math.max(0, loss));
}

/** When each player is expected to be drafted: ADP, or the ranking order without one (REQ-SRC-04). */
export function expectedPicks(
  rows: readonly DraftPlayerRow[],
  base: ValueMap,
  mode: DraftMode,
): { byPlayer: Map<string, ExpectedPick>; fromRanking: boolean } {
  const pool = rows
    .filter((r) => mode !== "rookie" || r.rookie)
    .filter((r) => valueOf(base, r.playerId) !== null)
    .sort((a, b) => valueOf(base, b.playerId)! - valueOf(base, a.playerId)!);
  const listed = pool.map((r) => r.adpMean).filter((v): v is number => v !== null);
  const fromRanking = listed.length < MIN_ADP_PLAYERS;
  const lastListed = fromRanking ? 0 : Math.max(...listed);

  const byPlayer = new Map<string, ExpectedPick>();
  pool.forEach((row, i) => {
    if (!fromRanking && row.adpMean !== null) {
      const std = row.adpStd !== null && row.adpStd > 0 ? row.adpStd : estimateSigma(row.adpMean);
      byPlayer.set(row.playerId, { mean: row.adpMean, std });
      return;
    }
    const mean = fromRanking ? i + 1 : Math.max(i + 1, Math.ceil(lastListed) + 1);
    byPlayer.set(row.playerId, { mean, std: estimateSigma(mean) });
  });
  return { byPlayer, fromRanking };
}

/**
 * Overall tier per player (REQ-TF-02 to REQ-TF-04): My Rankings when switched on, else
 * Flock (rookie tiers in a rookie draft), else tiers calculated from the values. Redraft
 * always calculates them, because Flock tiers are dynasty tiers. A player without a
 * source tier joins the tier whose average value is closest.
 */
export function rankingTiers(
  rows: readonly DraftPlayerRow[],
  base: ValueMap,
  mode: DraftMode,
  myRanking: Pick<MyRankingContext, "tierById"> | null,
): Map<string, number> {
  const sourceTier = (row: DraftPlayerRow): number | null => {
    if (myRanking) return myRanking.tierById.get(row.playerId) ?? null;
    if (mode === "redraft") return null;
    return mode === "rookie" ? row.flockRookieTier : row.flockAverageTier;
  };
  const tiers = new Map<string, number>();
  const sums = new Map<number, { total: number; n: number }>();
  for (const row of rows) {
    const tier = sourceTier(row);
    if (tier === null) continue;
    tiers.set(row.playerId, tier);
    const value = valueOf(base, row.playerId);
    if (value === null) continue;
    const sum = sums.get(tier) ?? { total: 0, n: 0 };
    sums.set(tier, { total: sum.total + value, n: sum.n + 1 });
  }

  const valued = rows
    .map((r) => ({ playerId: r.playerId, value: valueOf(base, r.playerId) }))
    .filter((r): r is { playerId: string; value: number } => r.value !== null);
  if (sums.size === 0) return valueTiers(valued);

  const means = [...sums].map(([tier, s]) => ({ tier, mean: s.total / s.n }));
  for (const { playerId, value } of valued) {
    if (tiers.has(playerId)) continue;
    const closest = means.reduce((best, m) =>
      Math.abs(m.mean - value) < Math.abs(best.mean - value) ? m : best,
    );
    tiers.set(playerId, closest.tier);
  }
  return tiers;
}

export function prepareBoard(
  rows: readonly DraftPlayerRow[],
  mode: DraftMode,
  deps: { aggregator: ConsensusAggregatorService; myRanking: MyRankingContext | null },
): PreparedBoard {
  const consensus = new Map<string, ConsensusValue>();
  const outputs = deps.aggregator.aggregate(buildConsensusInputs(rows, mode), {
    weights: SOURCE_WEIGHTS[mode],
  });
  for (const [id, c] of outputs) {
    consensus.set(id, { baseValue: c.baseValue, divergence: c.divergence });
  }
  // The market's expectation comes from the consensus; the user's own ranks do not move it.
  const { byPlayer, fromRanking } = expectedPicks(rows, consensus, mode);
  const base = deps.myRanking ? blendMyRankBaseValues(consensus, deps.myRanking) : consensus;
  return {
    base,
    expected: byPlayer,
    adpFromRanking: fromRanking,
    tiers: rankingTiers(rows, base, mode, deps.myRanking),
  };
}

export interface ScoreBoardInput {
  rows: readonly DraftPlayerRow[];
  board: PreparedBoard;
  pickedIds: ReadonlySet<string>;
  /** Opponents' picks before the user's next pick; null when the user has no later pick. */
  opponentPicks: readonly number[] | null;
  needMultipliers: ReadonlyMap<string, number>;
  /** Position → hazard factor while the position is on a run. */
  hazardFactors: Readonly<Record<string, number>>;
  /** Players on the user's avoid list (REQ-MR-14). */
  avoidIds: ReadonlySet<string> | null;
}

export function scoreBoard(input: ScoreBoardInput): Map<string, PlayerScore> {
  const { board, pickedIds, opponentPicks } = input;
  const available = input.rows
    .map((row) => ({ row, value: valueOf(board.base, row.playerId) }))
    .filter((p): p is { row: DraftPlayerRow; value: number } => p.value !== null)
    .filter((p) => !pickedIds.has(p.row.playerId))
    .sort((a, b) => b.value - a.value);

  const survival = new Map<string, number>();
  const bestIfWaiting = new Map<string, number>();
  if (opponentPicks) {
    // Expected best per position: walk down by value; `gone` = everyone better was taken.
    const gone = new Map<string, number>();
    for (const { row, value } of available) {
      // No expected pick means "not in this draft", e.g. veterans in a rookie draft.
      const expected = board.expected.get(row.playerId);
      if (!expected) continue;
      const p = pStillAvailable(expected, opponentPicks, input.hazardFactors[row.position]);
      survival.set(row.playerId, p);
      const goneBefore = gone.get(row.position) ?? 1;
      const soFar = bestIfWaiting.get(row.position) ?? 0;
      bestIfWaiting.set(row.position, soFar + goneBefore * p * value);
      gone.set(row.position, goneBefore * (1 - p));
    }
  }

  const out = new Map<string, PlayerScore>();
  for (const row of input.rows) {
    const value = valueOf(board.base, row.playerId);
    if (value === null) continue;
    const pAvailAtNext = survival.get(row.playerId) ?? null;
    const valueIfWaiting = pAvailAtNext === null ? null : (bestIfWaiting.get(row.position) ?? null);
    const bonus = valueIfWaiting === null ? 0 : waitingBonus(value, valueIfWaiting);
    const need = input.needMultipliers.get(row.playerId) ?? 1;
    const avoid = input.avoidIds?.has(row.playerId) ? AVOID_WCS_FACTOR : 1;
    out.set(row.playerId, {
      score: value * need * (1 + bonus) * avoid,
      waitingBonus: bonus,
      valueIfWaiting,
      pAvailAtNext,
    });
  }
  return out;
}

/** Tier first, then draft score; players without a value last (REQ-TF-01). */
export function compareRanking(
  a: { rankingTier: number | null; weightedCompositeScore: number | null; sleeperRank: number },
  b: { rankingTier: number | null; weightedCompositeScore: number | null; sleeperRank: number },
): number {
  return (
    (a.rankingTier ?? Number.MAX_SAFE_INTEGER) - (b.rankingTier ?? Number.MAX_SAFE_INTEGER) ||
    (b.weightedCompositeScore ?? -1) - (a.weightedCompositeScore ?? -1) ||
    a.sleeperRank - b.sleeperRank
  );
}

export function sortByRanking<T extends Pick<DraftPlayerRow, "playerId" | "sleeperRank">>(
  rows: readonly T[],
  tiers: ReadonlyMap<string, number>,
  scores: ReadonlyMap<string, PlayerScore>,
): T[] {
  const key = (r: T) => ({
    rankingTier: tiers.get(r.playerId) ?? null,
    weightedCompositeScore: scores.get(r.playerId)?.score ?? null,
    sleeperRank: r.sleeperRank,
  });
  return [...rows].sort((a, b) => compareRanking(key(a), key(b)));
}
