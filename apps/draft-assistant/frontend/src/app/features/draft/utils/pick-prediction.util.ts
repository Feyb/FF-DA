import {
  type CurrentDraft,
  draftWeight,
  type HistoryDraft,
} from "../../../core/services/draft-history/draft-history.util";
import { createRng } from "../../../core/utils/random.util";
import type { ExpectedPick } from "../../../core/utils/survival.util";
import { positionStarterNeeds } from "./starter-needs.util";

export interface PredictionPlayer {
  playerId: string;
  position: string;
  expected: ExpectedPick;
}

export interface PositionHabit {
  /** Log of taken versus expected; 0 = like the others. */
  habit: number;
  /** In how many drafts he took the position in this part. */
  drafts: number;
}

export interface ManagerHabits {
  draftCount: number;
  timesTaken: ReadonlyMap<string, number>;
  /** By player: log of taken versus expected; 0 = like the others. */
  players: ReadonlyMap<string, number>;
  /** One entry per part of the draft, by position. */
  positions: readonly ReadonlyMap<string, PositionHabit>[];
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
  /** Everybody who can still be drafted. */
  players: readonly PredictionPlayer[];
  /** Starting spots per slot name, such as `{ QB: 1, FLEX: 2 }`. */
  starterSlots: Readonly<Record<string, number>>;
  /** The picks to predict, in order. */
  picks: readonly PredictedPick[];
  weights?: PredictionWeights;
  /** False lets habits count in full, even those from a single draft. */
  limitHabits?: boolean;
}

/** For the hints. Learned from drafts up to 2024: docs/adr/0012-habits-must-prove-themselves.md */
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

const MAX_HABIT_FACTOR = 1.5;
const MIN_HABIT_FACTOR = 0.67;
const MIN_DRAFTS_FOR_FACTOR = 2;

const POSITIONS = ["QB", "RB", "WR", "TE"] as const;
/** Last round of each part of a draft; the fourth part is the rest. */
const PART_ENDS = [3, 7, 11];
/** On a log scale: about 1.5 times the ADP, and a few picks more for the first ones. */
const NORMAL_FALL = 0.4;
const FALL_OFFSET = 6;
/** Drafts that a habit must outweigh, so that one draft says little. */
const POSITION_PRIOR = 4;
const PLAYER_PRIOR = 2;
const TRIALS = 300;
const MIN_DRAFTS_TO_NAME = 3;
const MIN_RATIO_TO_NAME = 1.5;

function partOf(round: number): number {
  const part = PART_ENDS.findIndex((end) => round <= end);
  return part < 0 ? PART_ENDS.length : part;
}

const add = <K>(map: Map<K, number>, key: K, value: number) =>
  map.set(key, (map.get(key) ?? 0) + value);

/**
 * Compares a manager with the others in the same drafts, so that the format of a draft cannot look
 * like a habit. `drafts` are the drafts in which he picked.
 */
export function managerHabits(
  managerId: string,
  drafts: readonly HistoryDraft[],
  current: CurrentDraft,
): ManagerHabits | null {
  if (drafts.length === 0) return null;
  const timesTaken = new Map<string, number>();
  const taken = new Map<string, number>();
  const expected = new Map<string, number>();
  const parts = Array.from({ length: PART_ENDS.length + 1 }, () => ({
    taken: new Map<string, number>(),
    expected: new Map<string, number>(),
    drafts: new Map<string, number>(),
  }));

  for (const draft of drafts) {
    const weight = draftWeight(draft, current);
    const own = parts.map(() => new Map<string, number>());
    const others = parts.map(() => new Map<string, number>());
    for (const { playerId, position, round, managerId: pickedBy } of draft.picks) {
      add(expected, playerId, weight / Math.max(1, draft.teams));
      const isOwn = pickedBy === managerId;
      add((isOwn ? own : others)[partOf(round)], position, 1);
      if (!isOwn) continue;
      add(taken, playerId, weight);
      add(timesTaken, playerId, 1);
    }
    parts.forEach((part, i) => {
      const total = (counts: Map<string, number>) =>
        [...counts.values()].reduce((a, b) => a + b, 0);
      const ownTotal = total(own[i]);
      const othersTotal = total(others[i]);
      // With nobody to compare him to, his picks say nothing about a habit.
      if (ownTotal === 0 || othersTotal === 0) return;
      for (const position of POSITIONS) {
        const count = own[i].get(position) ?? 0;
        const share = (others[i].get(position) ?? 0) / othersTotal;
        add(part.taken, position, weight * count);
        add(part.expected, position, weight * ownTotal * share);
        if (count > 0) add(part.drafts, position, 1);
      }
    });
  }

  return {
    draftCount: drafts.length,
    timesTaken,
    players: new Map(
      [...expected].map(([playerId, e]) => [
        playerId,
        Math.log(((taken.get(playerId) ?? 0) + PLAYER_PRIOR) / (e + PLAYER_PRIOR)),
      ]),
    ),
    positions: parts.map(
      (part) =>
        new Map(
          [...part.taken].map(([position, t]) => [
            position,
            {
              habit: Math.log(
                (t + POSITION_PRIOR) / (part.expected.get(position)! + POSITION_PRIOR),
              ),
              drafts: part.drafts.get(position) ?? 0,
            },
          ]),
        ),
    ),
  };
}

/** Share of the starting spots for each position that are still open. */
function openShares(
  starterSlots: Readonly<Record<string, number>>,
  filled: Readonly<Record<string, number>>,
): Record<string, number> {
  const needs = positionStarterNeeds(starterSlots, filled);
  return Object.fromEntries(
    POSITIONS.map((pos) => [pos, needs[pos].open / Math.max(1, needs[pos].capacity)]),
  );
}

/** How much more often than others this manager takes the player with this pick; 1 = no habit. */
function habitFactor(
  { playerId, position }: Pick<PredictionPlayer, "playerId" | "position">,
  { round, habits }: Pick<PredictedPick, "round" | "habits">,
  weights: HabitWeights,
  limited: boolean,
): number {
  if (!habits || (limited && habits.draftCount < MIN_DRAFTS_FOR_FACTOR)) return 1;
  const factor = Math.exp(
    weights.positionHabit * (habits.positions[partOf(round)].get(position)?.habit ?? 0) +
      weights.playerHabit * (habits.players.get(playerId) ?? 0),
  );
  return limited ? Math.min(MAX_HABIT_FACTOR, Math.max(MIN_HABIT_FACTOR, factor)) : factor;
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
      picks.map((pick) => habitFactor(player, pick, weights, true)),
    ]),
  );
}

/** What does not depend on the picks before: ADP and habits. */
function fixedWeight(
  player: PredictionPlayer,
  pick: PredictedPick,
  weights: PredictionWeights,
  limitHabits: boolean,
): number {
  const { pickNo } = pick;
  const { expected } = player;
  const late = Math.log(expected.mean / pickNo);
  const fallen = Math.log((pickNo + FALL_OFFSET) / (expected.mean + FALL_OFFSET));
  return (
    habitFactor(player, pick, weights, limitHabits) *
    Math.exp(-weights.late * Math.max(0, late) - weights.fallen * Math.max(0, fallen - NORMAL_FALL))
  );
}

/**
 * The chance of each player for each pick, after the picks before it. The first pick is exact.
 * The later ones are the average over simulated drafts, always with the same random numbers.
 */
export function predictPicks({
  players,
  starterSlots,
  picks,
  weights = PREDICTION_WEIGHTS,
  limitHabits = true,
}: PredictionInput): Map<string, number>[] {
  const pool = [...players].sort((a, b) => a.expected.mean - b.expected.mean);
  const count = pool.length;
  const positions = pool.map((p) => p.position);
  const fixed = picks.map((pick) =>
    Float64Array.from(pool, (p) => fixedWeight(p, pick, weights, limitHabits)),
  );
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
        (weight, i) => weight * Math.exp(weights.need * (open[positions[i]] ?? 0)),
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
    const inPart = habits.positions[part].get(position);
    if (
      inPart &&
      inPart.drafts >= MIN_DRAFTS_TO_NAME &&
      inPart.habit >= Math.log(MIN_RATIO_TO_NAME)
    ) {
      const first = (PART_ENDS[part - 1] ?? 0) + 1;
      const rounds =
        part < PART_ENDS.length
          ? `in rounds ${first} to ${PART_ENDS[part]}`
          : `from round ${first}`;
      return `Likes ${position}s ${rounds} (${inPart.drafts} of ${habits.draftCount} drafts)`;
    }
  }
  const open = openShares(starterSlots, filled);
  const average = POSITIONS.reduce((sum, pos) => sum + open[pos], 0) / POSITIONS.length;
  const hasOwnSpot = (filled[position] ?? 0) < (starterSlots[position] ?? 0);
  if (hasOwnSpot && open[position] > average) return `Open starting spot at ${position}`;
  const place = Math.round(expected.mean);
  return adpFromRanking ? `Number ${place} in the ranking` : `Usually drafted around pick ${place}`;
}
