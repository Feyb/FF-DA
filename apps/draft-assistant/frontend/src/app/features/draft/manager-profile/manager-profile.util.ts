import type {
  CurrentDraft,
  HistoryDraft,
} from "../../../core/services/draft-history/draft-history.util";
import { FANTASY_POSITIONS, type FantasyPosition } from "../../../core/utils/fantasy-stats.util";
import type { DraftMode } from "../config/mode-weights";
import {
  compareWithOthers,
  type Count,
  countPicks,
  EARLY_PART,
  type PastDraft,
  pastDrafts,
  positionInPart,
  timesTaken,
} from "../utils/draft-habits.util";

export interface DraftHabit {
  label: string;
  /** What `share` is a share of, such as "early picks". */
  unit: string;
  share: number;
  othersShare: number;
  /** See `ClearHabit`. */
  shownIn: number;
  drafts: number;
}

export type RoundRow = { round: number; other: number } & Record<FantasyPosition, number>;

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

/** A pick is a reach or value from this distance to ADP on, relative to the pick number. */
const ADP_DISTANCE = 0.25;
const MAX_TEAMS = 3;
const MAX_PLAYERS = 5;
const HABITS_ON_BOARD = 2;

const stacks: Count = (picks) => {
  // Picks without a known manager can be from several teams.
  if (picks.some((pick) => pick.managerId === null)) return { hits: 0, of: 0 };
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
  const past = pastDrafts(managerId, history, current);
  // Everybody takes only rookies in a rookie draft, and hardly ever a quarterback with his receiver.
  const withVeterans = past.filter(({ draft }) => draft.mode !== "rookie");

  const habit = (
    from: readonly PastDraft[],
    count: Count,
    unit: string,
    labels: { more?: string; less?: string },
  ): DraftHabit[] => {
    const { share, othersShare, clear } = compareWithOthers(from, count);
    const label = clear && labels[clear.direction];
    if (!label) return [];
    return [{ label, unit, share, othersShare, shownIn: clear.shownIn, drafts: clear.drafts }];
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
    drafts: past.length,
    habits: [
      ...FANTASY_POSITIONS.flatMap((position) =>
        habit(past, positionInPart(position, EARLY_PART), "early picks", {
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
    teams: [...new Set(past.flatMap(({ own }) => own.flatMap((pick) => pick.team ?? [])))]
      .flatMap((team) =>
        habit(
          past,
          countPicks((pick) => pick.team === team),
          "picks",
          { more: team },
        ),
      )
      .sort(byDifference)
      .slice(0, MAX_TEAMS),
    players: mostDrafted(past),
    rounds: positionsByRound(past, current.mode),
  };
}

/** The short form for the board, where a team has about 75 px. */
export function boardNote({ habits, drafts }: ManagerProfile): BoardNote {
  return {
    habits: habits
      .slice(0, HABITS_ON_BOARD)
      .map(({ label, shownIn, drafts: compared }) => `${label} (${shownIn} of ${compared})`),
    drafts: drafts === 0 ? "No draft history" : `${drafts} ${drafts === 1 ? "draft" : "drafts"}`,
  };
}

const byDifference = (a: DraftHabit, b: DraftHabit): number =>
  Math.abs(b.share - b.othersShare) - Math.abs(a.share - a.othersShare);

function mostDrafted(past: readonly PastDraft[]): ManagerProfile["players"] {
  return [...timesTaken(past)]
    .map(([playerId, drafts]) => ({ playerId, drafts }))
    .filter(({ drafts }) => drafts > 1)
    .sort((a, b) => b.drafts - a.drafts)
    .slice(0, MAX_PLAYERS);
}

function positionsByRound(past: readonly PastDraft[], wanted: DraftMode): ManagerProfile["rounds"] {
  const ofKind = (mode: DraftMode) => past.filter(({ draft }) => draft.mode === mode);
  const kinds: DraftMode[] = ["startup", "redraft", "rookie"];
  const mode = ofKind(wanted).length
    ? wanted
    : kinds.sort((a, b) => ofKind(b).length - ofKind(a).length)[0];
  const counted = ofKind(mode);
  if (counted.length === 0) return null;

  const rows = new Map<number, RoundRow>();
  for (const { round, position } of counted.flatMap(({ own }) => own)) {
    const row = rows.get(round) ?? { round, QB: 0, RB: 0, WR: 0, TE: 0, other: 0 };
    row[FANTASY_POSITIONS.find((known) => known === position) ?? "other"]++;
    rows.set(round, row);
  }
  return {
    mode,
    drafts: counted.length,
    rows: [...rows.values()].sort((a, b) => a.round - b.round),
  };
}
