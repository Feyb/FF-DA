/** The one source for habits, so that board, profile and likely picks cannot contradict each other. */
import {
  type CurrentDraft,
  draftWeight,
  type HistoryDraft,
  type HistoryPick,
} from "../../../core/services/draft-history/draft-history.util";
import { FANTASY_POSITIONS } from "../../../core/utils/fantasy-stats.util";

/** Last round of each part of a draft; the fourth part is the rest. */
const PART_ENDS = [3, 7, 11];
/** The part where a position says most about a manager. */
export const EARLY_PART = 0;

const MIN_DRAFTS = 3;
const MORE = 1.5;
const LESS = 2 / 3;
/** Keeps a habit that is exactly at the limit, in spite of rounding. */
const TOLERANCE = 1e-9;
/** Drafts that a lean must outweigh, so that one draft says little. */
const POSITION_PRIOR = 4;
const PLAYER_PRIOR = 2;

interface Tally {
  hits: number;
  of: number;
}
/** Counts for one manager in one draft. */
export type Count = (picks: readonly HistoryPick[], draft: HistoryDraft) => Tally;

export interface PastDraft {
  draft: HistoryDraft;
  weight: number;
  own: HistoryPick[];
  /** One group per manager. Picks without a known manager are one group. */
  others: HistoryPick[][];
}

/** A manager against the others in the same drafts, so that a format cannot look like a habit. */
export interface Comparison {
  share: number;
  othersShare: number;
  /** Weighted: how often he did it, and how often the others would have with his picks. */
  hits: number;
  expected: number;
  /** Null when he does it about as often as the others, or too few drafts show it. */
  clear: ClearHabit | null;
}

export interface ClearHabit {
  direction: "more" | "less";
  /** In how many of the drafts he did it more, or less, than the others. */
  shownIn: number;
  /** Drafts that could be compared. */
  drafts: number;
}

export interface PositionLean {
  /** Log of taken versus expected; 0 = like the others. */
  lean: number;
  clear: ClearHabit | null;
}

export interface ManagerHabits {
  draftCount: number;
  timesTaken: ReadonlyMap<string, number>;
  /** By player: log of taken versus expected; 0 = like the others. */
  players: ReadonlyMap<string, number>;
  /** One entry per part of the draft, by position. */
  positions: readonly ReadonlyMap<string, PositionLean>[];
}

export function partOf(round: number): number {
  const part = PART_ENDS.findIndex((end) => round <= end);
  return part < 0 ? PART_ENDS.length : part;
}

export function roundsOfPart(part: number): string {
  const first = (PART_ENDS[part - 1] ?? 0) + 1;
  return part < PART_ENDS.length
    ? `in rounds ${first} to ${PART_ENDS[part]}`
    : `from round ${first}`;
}

export const countPicks =
  (isHit: (pick: HistoryPick) => boolean): Count =>
  (picks) => ({ hits: picks.filter(isHit).length, of: picks.length });

export const positionInPart =
  (position: string, part: number): Count =>
  (picks) => {
    const inPart = picks.filter((pick) => partOf(pick.round) === part);
    return { hits: inPart.filter((pick) => pick.position === position).length, of: inPart.length };
  };

export function pastDrafts(
  managerId: string,
  history: readonly HistoryDraft[],
  current: CurrentDraft,
): PastDraft[] {
  return history.map((draft) => {
    const groups = new Map<string | null, HistoryPick[]>();
    for (const pick of draft.picks) {
      const group = groups.get(pick.managerId);
      if (group) group.push(pick);
      else groups.set(pick.managerId, [pick]);
    }
    const own = groups.get(managerId) ?? [];
    groups.delete(managerId);
    return { draft, weight: draftWeight(draft, current), own, others: [...groups.values()] };
  });
}

export function compareWithOthers(past: readonly PastDraft[], count: Count): Comparison {
  let weightSum = 0;
  let hits = 0;
  let expected = 0;
  let drafts = 0;
  /** How often the others would have done it with his picks, without weights. */
  let chances = 0;
  let moreIn = 0;
  let lessIn = 0;
  for (const { draft, weight, own, others } of past) {
    const mine = count(own, draft);
    const tallies = others.map((picks) => count(picks, draft));
    const othersOf = sum(tallies.map((tally) => tally.of));
    // With nobody to compare him to, his picks say nothing about a habit.
    if (mine.of === 0 || othersOf === 0) continue;
    const othersShare = sum(tallies.map((tally) => tally.hits)) / othersOf;
    drafts++;
    weightSum += weight * mine.of;
    hits += weight * mine.hits;
    expected += weight * mine.of * othersShare;
    chances += mine.of * othersShare;
    if (mine.hits / mine.of > othersShare) moreIn++;
    if (mine.hits / mine.of < othersShare) lessIn++;
  }

  let clear: ClearHabit | null = null;
  if (moreIn >= MIN_DRAFTS && hits >= expected * MORE - TOLERANCE) {
    clear = { direction: "more", shownIn: moreIn, drafts };
  } else if (
    lessIn >= MIN_DRAFTS &&
    // Leaving out what hardly anybody does says nothing.
    chances >= MIN_DRAFTS - TOLERANCE &&
    hits <= expected * LESS + TOLERANCE
  ) {
    clear = { direction: "less", shownIn: lessIn, drafts };
  }
  const shareOf = (value: number) => (weightSum > 0 ? value / weightSum : 0);
  return { share: shareOf(hits), othersShare: shareOf(expected), hits, expected, clear };
}

/** A player is taken once per draft, so this is the number of drafts. */
export function timesTaken(past: readonly PastDraft[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { playerId } of past.flatMap(({ own }) => own)) add(counts, playerId, 1);
  return counts;
}

/** `history` are the drafts in which he picked. */
export function managerHabits(
  managerId: string,
  history: readonly HistoryDraft[],
  current: CurrentDraft,
): ManagerHabits | null {
  if (history.length === 0) return null;
  const past = pastDrafts(managerId, history, current);

  const taken = new Map<string, number>();
  const expected = new Map<string, number>();
  for (const { draft, weight, own } of past) {
    for (const { playerId } of own) add(taken, playerId, weight);
    for (const { playerId } of draft.picks) {
      add(expected, playerId, weight / Math.max(1, draft.teams));
    }
  }

  return {
    draftCount: history.length,
    timesTaken: timesTaken(past),
    players: new Map(
      [...expected].map(([playerId, e]) => [
        playerId,
        leanOf(taken.get(playerId) ?? 0, e, PLAYER_PRIOR),
      ]),
    ),
    positions: Array.from(
      { length: PART_ENDS.length + 1 },
      (_, part) =>
        new Map(
          FANTASY_POSITIONS.map((position) => {
            const {
              hits,
              expected: e,
              clear,
            } = compareWithOthers(past, positionInPart(position, part));
            return [position, { lean: leanOf(hits, e, POSITION_PRIOR), clear }];
          }),
        ),
    ),
  };
}

const leanOf = (taken: number, expected: number, prior: number): number =>
  Math.log((taken + prior) / (expected + prior));

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

const add = <K>(map: Map<K, number>, key: K, value: number) =>
  map.set(key, (map.get(key) ?? 0) + value);
