/** Why the ranking works this way: docs/adr/0005-tier-first-market-only-draft-score.md */
import type { DraftPlayerRow } from "../../../core/models";
import type { ConsensusAggregatorService } from "../../../core/services/consensus-aggregator.service";
import {
  type ExpectedPick,
  MIN_ADP_PLAYERS,
  survivalOdds,
} from "../../../core/utils/survival.util";
import {
  AVOID_WCS_FACTOR,
  blendMyRankBaseValues,
  MyRankingContext,
} from "../../my-rankings/my-rankings.util";
import { valueTiers } from "../board-tier.util";
import { type DraftMode, sourceWeights } from "../config/mode-weights";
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
  /** Only players on the ADP list behind `expected`; empty while the ranking stands in for it. */
  adp: Map<string, number>;
  adpFromRanking: boolean;
  tiers: Map<string, number>;
}

export interface PlayerScore {
  score: number;
  waitingBonus: number;
  valueIfWaiting: number | null;
  pAvailAtNext: number | null;
}

export const MAX_WAITING_BONUS = 0.15;

const valueOf = (base: ValueMap, id: string): number | null => base.get(id)?.baseValue ?? null;

export function waitingBonus(valueNow: number, valueIfWaiting: number): number {
  if (valueNow <= 0) return 0;
  const loss = (0.5 * (valueNow - valueIfWaiting)) / valueNow;
  return Math.min(MAX_WAITING_BONUS, Math.max(0, loss));
}

export function expectedPicks(
  rows: readonly DraftPlayerRow[],
  base: ValueMap,
  mode: DraftMode,
): {
  byPlayer: Map<string, ExpectedPick>;
  adp: Map<string, number>;
  fromRanking: boolean;
} {
  const pool = rows
    .filter((r) => mode !== "rookie" || r.rookie)
    .filter((r) => valueOf(base, r.playerId) !== null)
    .sort((a, b) => valueOf(base, b.playerId)! - valueOf(base, a.playerId)!);
  // Lists are never mixed: one player's place only makes sense next to the others of his list.
  const useSleeper = pool.filter((r) => r.sleeperAdp !== null).length >= MIN_ADP_PLAYERS;
  const adpOf = (row: DraftPlayerRow): number | null => (useSleeper ? row.sleeperAdp : row.adpMean);
  const listed = pool.map(adpOf).filter((v): v is number => v !== null);
  const fromRanking = listed.length < MIN_ADP_PLAYERS;
  const lastListed = fromRanking ? 0 : Math.max(...listed);

  const byPlayer = new Map<string, ExpectedPick>();
  const adpByPlayer = new Map<string, number>();
  pool.forEach((row, i) => {
    const adp = adpOf(row);
    if (!fromRanking && adp !== null) {
      byPlayer.set(row.playerId, { mean: adp });
      adpByPlayer.set(row.playerId, adp);
      return;
    }
    const mean = fromRanking ? i + 1 : Math.max(i + 1, Math.ceil(lastListed) + 1);
    byPlayer.set(row.playerId, { mean });
  });
  return { byPlayer, adp: adpByPlayer, fromRanking };
}

/** Flock tiers are dynasty tiers, so a redraft always calculates its own. */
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
  { mode, superflex }: { mode: DraftMode; superflex: boolean },
  deps: {
    aggregator: ConsensusAggregatorService;
    myRanking: MyRankingContext | null;
  },
): PreparedBoard {
  const consensus = new Map<string, ConsensusValue>();
  const outputs = deps.aggregator.aggregate(buildConsensusInputs(rows, mode), {
    weights: sourceWeights(mode, superflex),
  });
  for (const [id, c] of outputs) {
    consensus.set(id, { baseValue: c.baseValue, divergence: c.divergence });
  }
  // The market's expectation comes from the consensus; the user's own ranks do not move it.
  const { byPlayer, adp, fromRanking } = expectedPicks(rows, consensus, mode);
  const base = deps.myRanking ? blendMyRankBaseValues(consensus, deps.myRanking) : consensus;
  return {
    base,
    expected: byPlayer,
    adp,
    adpFromRanking: fromRanking,
    tiers: rankingTiers(rows, base, mode, deps.myRanking),
  };
}

export interface ScoreBoardInput {
  rows: readonly DraftPlayerRow[];
  board: PreparedBoard;
  pickedIds: ReadonlySet<string>;
  opponentPicks: readonly number[] | null;
  needMultipliers: ReadonlyMap<string, number>;
  hazardFactors: Readonly<Record<string, number>>;
  /** By player, one per opponent pick (`oddsHabitFactors`). */
  habitFactors?: ReadonlyMap<string, readonly number[]>;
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
    // No expected pick means "not in this draft", e.g. veterans in a rookie draft.
    const inDraft = available.flatMap(({ row, value }) => {
      const expected = board.expected.get(row.playerId);
      return expected ? [{ row, value, expected }] : [];
    });
    const odds = survivalOdds(
      inDraft.map(({ row, expected }) => ({
        ...expected,
        hazardFactor: input.hazardFactors[row.position],
        habitFactors: input.habitFactors?.get(row.playerId),
      })),
      opponentPicks,
    );
    // Expected best per position: walk down by value; `gone` = everyone better was taken.
    const gone = new Map<string, number>();
    inDraft.forEach(({ row, value }, i) => {
      const p = odds[i];
      survival.set(row.playerId, p);
      const goneBefore = gone.get(row.position) ?? 1;
      const soFar = bestIfWaiting.get(row.position) ?? 0;
      bestIfWaiting.set(row.position, soFar + goneBefore * p * value);
      gone.set(row.position, goneBefore * (1 - p));
    });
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

export function compareRanking(
  a: {
    rankingTier: number | null;
    weightedCompositeScore: number | null;
    sleeperRank: number;
  },
  b: {
    rankingTier: number | null;
    weightedCompositeScore: number | null;
    sleeperRank: number;
  },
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
