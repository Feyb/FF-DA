import type {
  DraftPlayerRow,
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
  roundForPick,
} from "./pick-order.util";
import type { ExpectedPick } from "./draft-score.util";
import {
  type PredictedPick,
  type PredictionInput,
  type PredictionPlayer,
  pickReason,
  predictPicks,
} from "./pick-prediction.util";
import { countSlots } from "./starter-needs.util";

export const PLAYERS_PER_PICK = 5;

export interface UpcomingPick {
  pickNo: number;
  round: number;
  /** Slot and roster of the manager who owns the pick now. */
  slot: number;
  rosterId: number | null;
}

export interface LikelyPlayer {
  playerId: string;
  /** 0 to 1, for this pick and after the picks before it. */
  chance: number;
  reason: string;
}

export interface UpcomingManagerPick extends UpcomingPick {
  managerId: string | null;
  /** Finished drafts of the manager. Null for an opponent of a mock draft who is no manager. */
  draftCount: number | null;
}

export interface LikelyPicks extends UpcomingManagerPick {
  isOnClock: boolean;
  players: LikelyPlayer[];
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
      return [{ pickNo, round: roundForPick(pickNo, teams), slot, rosterId: owner.rosterId }];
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
  return countSlots(league.roster_positions);
}

/** Players without an expected pick are not part of this draft. */
export function predictionPlayers(
  rows: readonly Pick<DraftPlayerRow, "playerId" | "position">[],
  expected: ReadonlyMap<string, ExpectedPick>,
  pickedIds: ReadonlySet<string>,
): PredictionPlayer[] {
  return rows.flatMap(({ playerId, position }) => {
    const pick = expected.get(playerId);
    return pick && !pickedIds.has(playerId) ? [{ playerId, position, expected: pick }] : [];
  });
}

function likelyPlayers(input: PredictionInput, adpFromRanking: boolean): LikelyPlayer[][] {
  const playerById = new Map(input.players.map((player) => [player.playerId, player]));
  return predictPicks(input).map((chances, index) => {
    const pick: PredictedPick = input.picks[index];
    return [...chances]
      .sort((a, b) => b[1] - a[1])
      .slice(0, PLAYERS_PER_PICK)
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

/** `managers` names who makes each of the picks in `input`, in the same order. */
export function likelyPicksOf(
  input: PredictionInput,
  managers: readonly UpcomingManagerPick[],
  { adpFromRanking, currentPickNo }: { adpFromRanking: boolean; currentPickNo: number },
): LikelyPicks[] {
  const likely = likelyPlayers(input, adpFromRanking);
  return managers.map(({ pickNo, round, slot, rosterId, managerId, draftCount }, i) => ({
    pickNo,
    round,
    slot,
    rosterId,
    managerId,
    draftCount,
    isOnClock: pickNo === currentPickNo,
    players: likely[i],
  }));
}
