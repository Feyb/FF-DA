import {
  type CurrentDraft,
  draftWeight,
  type HistoryDraft,
  type HistoryPick,
} from "../../../core/services/draft-history/draft-history.util";
import type { DraftMode } from "../config/mode-weights";

export interface DraftHabit {
  label: string;
  /** What `share` is a share of, such as "early picks". */
  unit: string;
  share: number;
  othersShare: number;
  /** In how many of his drafts he did this more, or less, than the others. */
  shownIn: number;
  drafts: number;
}

const POSITIONS = ["QB", "RB", "WR", "TE"] as const;
type Position = (typeof POSITIONS)[number];
export type RoundRow = { round: number; other: number } & Record<Position, number>;

export interface ManagerProfile {
  drafts: number;
  habits: DraftHabit[];
  teams: DraftHabit[];
  players: { playerId: string; drafts: number }[];
  /** Picks per round and position, for one kind of draft. */
  rounds: { mode: DraftMode; drafts: number; rows: RoundRow[] } | null;
}

export interface BoardNote {
  habits: string[];
  drafts: string;
}

interface Tally {
  hits: number;
  of: number;
}
/** Counts for one manager in one draft. */
type Count = (picks: HistoryPick[], draft: HistoryDraft) => Tally;

const MIN_DRAFTS = 3;
const MORE = 1.5;
const LESS = 2 / 3;
/** Keeps a habit that is exactly at the limit, in spite of rounding. */
const TOLERANCE = 1e-9;
/** A pick is a reach or value from this distance to ADP on, relative to the pick number. */
const ADP_DISTANCE = 0.25;
const MAX_TEAMS = 3;
const MAX_PLAYERS = 5;
const HABITS_ON_BOARD = 2;

const countPicks =
  (isHit: (pick: HistoryPick) => boolean): Count =>
  (picks) => ({ hits: picks.filter(isHit).length, of: picks.length });

/** The first quarter of the draft, where a position says most about a manager. */
const isEarly = (pick: HistoryPick, draft: HistoryDraft): boolean =>
  pick.round <= Math.ceil(draft.rounds / 4);

const earlyPicksAt =
  (position: Position): Count =>
  (picks, draft) =>
    countPicks((pick) => pick.position === position)(
      picks.filter((pick) => isEarly(pick, draft)),
      draft,
    );

const stacks: Count = (picks) => {
  const qbTeams = new Set(picks.filter((p) => p.position === "QB" && p.team).map((p) => p.team));
  const isStacked = picks.some(
    (p) => (p.position === "WR" || p.position === "TE") && qbTeams.has(p.team),
  );
  return { hits: isStacked ? 1 : 0, of: qbTeams.size > 0 ? 1 : 0 };
};

export function buildManagerProfile(
  managerId: string,
  history: readonly HistoryDraft[],
  current: CurrentDraft,
  adpByDraft: ReadonlyMap<string, ReadonlyMap<string, number>> = new Map(),
): ManagerProfile {
  const drafts = history.map((draft) => ({
    draft,
    weight: draftWeight(draft, current),
    byManager: groupByManager(draft.picks),
  }));
  const own = drafts.flatMap(({ byManager }) => byManager.get(managerId) ?? []);
  // Everybody takes only rookies in a rookie draft, and hardly ever a quarterback with his receiver.
  const withVeterans = drafts.filter(({ draft }) => draft.mode !== "rookie");

  const habit = (
    from: typeof drafts,
    count: Count,
    unit: string,
    labels: { more?: string; less?: string },
  ): DraftHabit[] => {
    let weightSum = 0;
    let hits = 0;
    let expected = 0;
    let compared = 0;
    /** How often the others would have done it with his picks. */
    let chances = 0;
    let moreIn = 0;
    let lessIn = 0;
    for (const { draft, weight, byManager } of from) {
      const mine = count(byManager.get(managerId) ?? [], draft);
      const others = [...byManager]
        .filter(([id]) => id !== managerId)
        .map(([, picks]) => count(picks, draft));
      const othersOf = sum(others.map((tally) => tally.of));
      if (mine.of === 0 || othersOf === 0) continue;
      const othersShare = sum(others.map((tally) => tally.hits)) / othersOf;
      compared++;
      weightSum += weight * mine.of;
      hits += weight * mine.hits;
      expected += weight * mine.of * othersShare;
      chances += mine.of * othersShare;
      if (mine.hits / mine.of > othersShare) moreIn++;
      if (mine.hits / mine.of < othersShare) lessIn++;
    }
    const result = (label: string, shownIn: number): DraftHabit[] => [
      {
        label,
        unit,
        share: hits / weightSum,
        othersShare: expected / weightSum,
        shownIn,
        drafts: compared,
      },
    ];
    if (labels.more && moreIn >= MIN_DRAFTS && hits >= expected * MORE - TOLERANCE) {
      return result(labels.more, moreIn);
    }
    // Leaving out what hardly anybody does says nothing.
    const isMissed = lessIn >= MIN_DRAFTS && chances >= MIN_DRAFTS - TOLERANCE;
    if (labels.less && isMissed && hits <= expected * LESS + TOLERANCE) {
      return result(labels.less, lessIn);
    }
    return [];
  };

  const againstAdp = (isHit: (distance: number) => boolean): Count => {
    return (picks, draft) => {
      const adp = adpByDraft.get(draft.draftId);
      const distances = picks.flatMap(({ playerId, pickNo }) => {
        const expectedPick = adp?.get(playerId);
        // Early picks are close together, so there the number of teams is the yardstick.
        return expectedPick === undefined
          ? []
          : [(pickNo - expectedPick) / Math.max(pickNo, draft.teams)];
      });
      return { hits: distances.filter(isHit).length, of: distances.length };
    };
  };

  return {
    drafts: drafts.length,
    habits: [
      ...POSITIONS.flatMap((position) =>
        habit(drafts, earlyPicksAt(position), "early picks", {
          more: `${position} early`,
          less: `${position} late`,
        }),
      ).sort(byDifference),
      ...habit(
        withVeterans,
        countPicks((pick) => pick.rookie),
        "picks",
        { more: "Likes rookies", less: "Prefers veterans" },
      ),
      ...habit(withVeterans, stacks, "drafts with a QB", {
        more: "Stacks QBs",
        less: "Rarely stacks QBs",
      }),
      // Somebody who strays far from ADP does both; the clearer one counts.
      ...[
        ...habit(
          withVeterans,
          againstAdp((distance) => distance <= -ADP_DISTANCE),
          "picks",
          { more: "Reaches for players" },
        ),
        ...habit(
          withVeterans,
          againstAdp((distance) => distance >= ADP_DISTANCE),
          "picks",
          { more: "Waits for value" },
        ),
      ]
        .sort(byDifference)
        .slice(0, 1),
    ],
    teams: [...new Set(own.flatMap((pick) => pick.team ?? []))]
      .flatMap((team) =>
        habit(
          drafts,
          countPicks((pick) => pick.team === team),
          "picks",
          { more: team },
        ),
      )
      .sort(byDifference)
      .slice(0, MAX_TEAMS),
    players: mostDrafted(own),
    rounds: positionsByRound(
      managerId,
      drafts.map(({ draft }) => draft),
      current.mode,
    ),
  };
}

/** The short form for the board, where a team has about 75 px. */
export function boardNote({ habits, drafts }: ManagerProfile): BoardNote {
  return {
    habits: habits.slice(0, HABITS_ON_BOARD).map((habit) => habit.label),
    drafts: drafts === 0 ? "No draft history" : `${drafts} ${drafts === 1 ? "draft" : "drafts"}`,
  };
}

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

const byDifference = (a: DraftHabit, b: DraftHabit): number =>
  Math.abs(b.share - b.othersShare) - Math.abs(a.share - a.othersShare);

function groupByManager(picks: readonly HistoryPick[]): Map<string, HistoryPick[]> {
  const groups = new Map<string, HistoryPick[]>();
  for (const pick of picks) {
    if (pick.managerId === null) continue;
    const group = groups.get(pick.managerId);
    if (group) group.push(pick);
    else groups.set(pick.managerId, [pick]);
  }
  return groups;
}

/** A player is taken once per draft, so his picks are the number of drafts. */
function mostDrafted(own: readonly HistoryPick[]): ManagerProfile["players"] {
  const counts = new Map<string, number>();
  for (const { playerId } of own) counts.set(playerId, (counts.get(playerId) ?? 0) + 1);
  return [...counts]
    .map(([playerId, drafts]) => ({ playerId, drafts }))
    .filter(({ drafts }) => drafts > 1)
    .sort((a, b) => b.drafts - a.drafts)
    .slice(0, MAX_PLAYERS);
}

function positionsByRound(
  managerId: string,
  drafts: readonly HistoryDraft[],
  wanted: DraftMode,
): ManagerProfile["rounds"] {
  const ofKind = (mode: DraftMode) => drafts.filter((draft) => draft.mode === mode);
  const kinds: DraftMode[] = ["startup", "redraft", "rookie"];
  const mode = ofKind(wanted).length
    ? wanted
    : kinds.sort((a, b) => ofKind(b).length - ofKind(a).length)[0];
  const counted = ofKind(mode);
  if (counted.length === 0) return null;

  const rows = new Map<number, RoundRow>();
  for (const { round, position } of counted.flatMap((draft) =>
    draft.picks.filter((pick) => pick.managerId === managerId),
  )) {
    const row = rows.get(round) ?? { round, QB: 0, RB: 0, WR: 0, TE: 0, other: 0 };
    row[POSITIONS.find((known) => known === position) ?? "other"]++;
    rows.set(round, row);
  }
  return {
    mode,
    drafts: counted.length,
    rows: [...rows.values()].sort((a, b) => a.round - b.round),
  };
}
