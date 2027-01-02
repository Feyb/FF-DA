import { FANTASY_POSITIONS } from "../../../core/utils/fantasy-stats.util";
import { createRng } from "../../../core/utils/random.util";
import type { ExpectedPick } from "../../../core/utils/survival.util";
import type { DraftMode } from "../config/mode-weights";
import { type ManagerHabits, partOf, roundsOfPart } from "./draft-habits.util";
import { positionStarterNeeds } from "./starter-needs.util";

export interface PredictionPlayer {
  playerId: string;
  position: string;
  expected: ExpectedPick;
}

export interface PredictedPick {
  pickNo: number;
  round: number;
  /** Any number that is the same for all picks of one manager. */
  manager: number;
  /** Players per position on his roster now. */
  filled: Readonly<Record<string, number>>;
  habits: ManagerHabits | null;
}

export interface HabitWeights {
  positionHabit: number;
  playerHabit: number;
}

/** How strongly each input counts. All inputs are logs, so a weight is an exponent. */
export interface PredictionWeights extends HabitWeights {
  /** Against players whose ADP is still to come. */
  late: number;
  /** Against players who fell so far that something must be wrong with them. */
  fallen: number;
  /** For the first ones in ADP order among the players left. */
  order: number;
  need: number;
}

export interface PredictionInput {
  mode: DraftMode;
  /** Everybody who can still be drafted. */
  players: readonly PredictionPlayer[];
  /** Starting spots per slot name, such as `{ QB: 1, FLEX: 2 }`. Empty: nobody has a need. */
  starterSlots: Readonly<Record<string, number>>;
  /** The picks to predict, in order. */
  picks: readonly PredictedPick[];
  weights?: PredictionWeights;
}

/** For the likely picks. Learned from drafts up to 2024: docs/adr/0012-habits-must-prove-themselves.md */
export const PREDICTION_WEIGHTS: PredictionWeights = {
  late: 4,
  fallen: 4,
  order: 0.68,
  need: 1.1,
  positionHabit: 0.4,
  playerHabit: 0.5,
};

/** For the survival odds. 0 until the backtest proves a gain: pick-backtest.spec.ts */
export const ODDS_HABIT_WEIGHTS: HabitWeights = { positionHabit: 0, playerHabit: 0 };

/** Rookies are taken by value. An estimate: docs/adr/0014-mock-opponents-use-the-live-prediction.md */
const MAX_ROOKIE_NEED_FACTOR = 1.5;

const MAX_HABIT_FACTOR = 1.5;
const MIN_HABIT_FACTOR = 0.67;
const MIN_DRAFTS_FOR_FACTOR = 2;

/** On a log scale: about 1.5 times the ADP, and a few picks more for the first ones. */
const NORMAL_FALL = 0.4;
const FALL_OFFSET = 6;
const TRIALS = 300;

/** Share of the starting spots for each position that are still open. */
function openShares(
  starterSlots: Readonly<Record<string, number>>,
  filled: Readonly<Record<string, number>>,
): Record<string, number> {
  const needs = positionStarterNeeds(starterSlots, filled);
  return Object.fromEntries(
    FANTASY_POSITIONS.map((pos) => [pos, needs[pos].open / Math.max(1, needs[pos].capacity)]),
  );
}

/** How much more often than others this manager takes the player with this pick; 1 = no habit. */
function habitFactor(
  { playerId, position }: Pick<PredictionPlayer, "playerId" | "position">,
  { round, habits }: Pick<PredictedPick, "round" | "habits">,
  weights: HabitWeights,
): number {
  if (!habits || habits.draftCount < MIN_DRAFTS_FOR_FACTOR) return 1;
  const factor = Math.exp(
    weights.positionHabit * (habits.positions[partOf(round)].get(position)?.lean ?? 0) +
      weights.playerHabit * (habits.players.get(playerId) ?? 0),
  );
  return Math.min(MAX_HABIT_FACTOR, Math.max(MIN_HABIT_FACTOR, factor));
}

/** One factor per pick for each player, for the survival odds. Empty while habits do not count. */
export function oddsHabitFactors(
  players: readonly Pick<PredictionPlayer, "playerId" | "position">[],
  picks: readonly Pick<PredictedPick, "round" | "habits">[],
  weights: HabitWeights = ODDS_HABIT_WEIGHTS,
): Map<string, number[]> {
  if (weights.positionHabit === 0 && weights.playerHabit === 0) return new Map();
  return new Map(
    players.map((player) => [
      player.playerId,
      picks.map((pick) => habitFactor(player, pick, weights)),
    ]),
  );
}

/** What does not depend on the picks before: ADP and habits. */
function fixedWeight(
  player: PredictionPlayer,
  pick: PredictedPick,
  weights: PredictionWeights,
): number {
  const { pickNo } = pick;
  const { expected } = player;
  const late = Math.log(expected.mean / pickNo);
  const fallen = Math.log((pickNo + FALL_OFFSET) / (expected.mean + FALL_OFFSET));
  return (
    habitFactor(player, pick, weights) *
    Math.exp(-weights.late * Math.max(0, late) - weights.fallen * Math.max(0, fallen - NORMAL_FALL))
  );
}

/**
 * The chance of each player for each pick, after the picks before it. The first pick is exact.
 * The later ones are the average over simulated drafts, always with the same random numbers.
 */
export function predictPicks({
  mode,
  players,
  starterSlots,
  picks,
  weights = PREDICTION_WEIGHTS,
}: PredictionInput): Map<string, number>[] {
  // The open share is 1 at most, so the weight is the log of the largest factor.
  const needWeight =
    mode === "rookie" ? Math.min(weights.need, Math.log(MAX_ROOKIE_NEED_FACTOR)) : weights.need;
  const pool = [...players].sort((a, b) => a.expected.mean - b.expected.mean);
  const count = pool.length;
  const positions = pool.map((p) => p.position);
  const fixed = picks.map((pick) => Float64Array.from(pool, (p) => fixedWeight(p, pick, weights)));
  const byOrder = Float64Array.from(pool, (_, i) => (i + 1) ** -weights.order);
  const totals = picks.map(() => new Float64Array(count));
  const chances = new Float64Array(count);
  const random = createRng(1);

  // A manager who picks again in the same simulation has the earlier players on his roster.
  const cache = new Map<string, Float64Array>();
  const weightsFor = (index: number, taken: readonly string[]): Float64Array => {
    const key = `${index}:${taken.join()}`;
    let result = cache.get(key);
    if (!result) {
      const filled: Record<string, number> = { ...picks[index].filled };
      for (const position of taken) filled[position] = (filled[position] ?? 0) + 1;
      const open = openShares(starterSlots, filled);
      result = fixed[index].map(
        (weight, i) => weight * Math.exp(needWeight * (open[positions[i]] ?? 0)),
      );
      cache.set(key, result);
    }
    return result;
  };

  // A single pick needs no simulation.
  const trials = picks.length > 1 ? TRIALS : 1;
  for (let trial = 0; trial < trials; trial++) {
    const gone = new Uint8Array(count);
    const takenBy = new Map<number, string[]>();
    picks.forEach(({ manager }, index) => {
      const own = takenBy.get(manager) ?? [];
      const base = weightsFor(index, own);
      let place = 0;
      let sum = 0;
      for (let i = 0; i < count; i++) {
        chances[i] = gone[i] ? 0 : base[i] * byOrder[place++];
        sum += chances[i];
      }
      if (sum === 0) return;
      let left = random() * sum;
      let chosen = -1;
      for (let i = 0; i < count; i++) {
        if (chances[i] === 0) continue;
        totals[index][i] += chances[i] / sum / trials;
        if (left > 0) chosen = i;
        left -= chances[i];
      }
      gone[chosen] = 1;
      takenBy.set(manager, [...own, positions[chosen]]);
    });
  }
  return totals.map((total) => new Map(pool.map((p, i) => [p.playerId, total[i]])));
}

export interface ReasonContext {
  pick: PredictedPick;
  starterSlots: Readonly<Record<string, number>>;
  /** True while the ranking order stands in for a missing ADP list. */
  adpFromRanking: boolean;
}

/** The strongest reason that can be shown in a few words, habits first. */
export function pickReason(
  { playerId, position, expected }: PredictionPlayer,
  { pick, starterSlots, adpFromRanking }: ReasonContext,
): string {
  const { habits, round, filled } = pick;
  if (habits) {
    const times = habits.timesTaken.get(playerId) ?? 0;
    if (times >= 2 && habits.players.get(playerId)! > 0) {
      return `Took him in ${times} of ${habits.draftCount} drafts`;
    }
    const part = partOf(round);
    const clear = habits.positions[part].get(position)?.clear;
    if (clear?.direction === "more") {
      return `Likes ${position}s ${roundsOfPart(part)} (${clear.shownIn} of ${clear.drafts} drafts)`;
    }
  }
  const open = openShares(starterSlots, filled);
  const average =
    FANTASY_POSITIONS.reduce((sum, pos) => sum + open[pos], 0) / FANTASY_POSITIONS.length;
  const hasOwnSpot = (filled[position] ?? 0) < (starterSlots[position] ?? 0);
  if (hasOwnSpot && open[position] > average) return `Open starting spot at ${position}`;
  const place = Math.round(expected.mean);
  return adpFromRanking ? `Number ${place} in the ranking` : `Usually drafted around pick ${place}`;
}
