import type {
  League,
  SleeperDraft,
  SleeperDraftPick,
  SleeperTradedPick,
} from "../../../core/models";
import {
  currentPickNumber,
  isUserOnClock,
  nextUserPick,
  openPicksBefore,
  pickOwners,
} from "./pick-order.util";
import {
  type PredictedPick,
  type PredictionInput,
  pickReason,
  predictPicks,
} from "./pick-prediction.util";

export const HINTS_PER_PICK = 5;

export interface UpcomingPick {
  pickNo: number;
  round: number;
  /** Slot and roster of the manager who owns the pick now. */
  slot: number;
  rosterId: number | null;
}

export interface PickHint {
  playerId: string;
  /** 0 to 1, for this pick and after the picks before it. */
  chance: number;
  reason: string;
}

/** The likely picks of one manager with one pick, best first. */
export interface LikelyPicks extends UpcomingPick {
  managerId: string | null;
  isOnClock: boolean;
  /** Finished drafts behind the hints. */
  draftCount: number;
  hints: PickHint[];
}

/** The open picks before the user's next turn. Their own pick on the clock is not among them. */
export function upcomingPicks(
  draft: SleeperDraft,
  picks: readonly SleeperDraftPick[],
  tradedPicks: readonly SleeperTradedPick[],
  userSlot: number | null,
): UpcomingPick[] {
  if (draft.status === "complete") return [];
  const owners = pickOwners(draft, tradedPicks);
  const teams = Number(draft.settings?.["teams"]);
  const slotByRoster = new Map(
    Object.entries(draft.slot_to_roster_id ?? {}).map(([slot, roster]) => [roster, Number(slot)]),
  );
  const current = currentPickNumber(picks);
  const next = userSlot === null ? null : nextUserPick(draft, picks, tradedPicks, userSlot);
  const isOwnTurn = userSlot !== null && isUserOnClock(draft, picks, tradedPicks, userSlot);
  return (next === null ? [current] : openPicksBefore(picks, next))
    .filter((pickNo) => !(isOwnTurn && pickNo === current))
    .flatMap((pickNo) => {
      const owner = owners.get(pickNo);
      if (!owner) return [];
      const slot = slotByRoster.get(owner.rosterId ?? NaN) ?? owner.slot;
      return [{ pickNo, round: Math.ceil(pickNo / teams), slot, rosterId: owner.rosterId }];
    });
}

/** Starting spots per slot name. A draft opened by its link has no league, only settings. */
export function starterSlotsOf(
  draft: SleeperDraft,
  league: Pick<League, "roster_positions"> | null,
): Record<string, number> {
  if (!league?.roster_positions?.length) {
    return Object.fromEntries(
      Object.entries(draft.settings ?? {})
        .filter(([key]) => key.startsWith("slots_"))
        .map(([key, count]) => [key.slice("slots_".length).toUpperCase(), Number(count)]),
    );
  }
  const slots: Record<string, number> = {};
  for (const slot of league.roster_positions) slots[slot] = (slots[slot] ?? 0) + 1;
  return slots;
}

/** Players per position, each player once, because a roster can already hold the picks. */
export function countByPosition(
  playerIds: readonly string[],
  positionById: ReadonlyMap<string, string>,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const id of new Set(playerIds)) {
    const position = positionById.get(id);
    if (position) counts[position] = (counts[position] ?? 0) + 1;
  }
  return counts;
}

export function likelyHints(input: PredictionInput, adpFromRanking: boolean): PickHint[][] {
  const playerById = new Map(input.players.map((player) => [player.playerId, player]));
  return predictPicks(input).map((chances, index) => {
    const pick: PredictedPick = input.picks[index];
    return [...chances]
      .sort((a, b) => b[1] - a[1])
      .slice(0, HINTS_PER_PICK)
      .map(([playerId, chance]) => ({
        playerId,
        chance,
        reason: pickReason(playerById.get(playerId)!, {
          pick,
          starterSlots: input.starterSlots,
          adpFromRanking,
        }),
      }));
  });
}
