/**
 * The real pick order of a Sleeper draft: snake, linear, third-round reversal
 * and traded picks. Shared by the draft grid and the ranking (REQ-PO-*).
 */
import { SleeperDraft, SleeperDraftPick, SleeperTradedPick } from "../../../core/models";

export interface PickOwner {
  /** 1-based draft slot the pick originally belongs to. */
  slot: number;
  /** Current holder after trades; null when Sleeper reports no roster ids. */
  rosterId: number | null;
}

const positiveInt = (value: unknown): number => {
  const n = Number(value ?? 0);
  return Number.isInteger(n) && n > 0 ? n : 0;
};

/** True when picks run from slot 1 upwards in this round. */
export function roundFlowsForward(draft: SleeperDraft, round: number): boolean {
  if ((draft.type ?? "").toLowerCase() === "linear") return true;
  const reversal = positiveInt(draft.settings?.["reversal_round"]);
  const effective = reversal > 1 && round >= reversal ? round - 1 : round;
  return effective % 2 === 1;
}

/** Overall pick number of a draft slot in a round. */
export function pickNumberFor(draft: SleeperDraft, round: number, slot: number): number {
  const teams = positiveInt(draft.settings?.["teams"]);
  const inRound = roundFlowsForward(draft, round) ? slot : teams - slot + 1;
  return (round - 1) * teams + inRound;
}

/** Owner of every pick in the draft, keyed by overall pick number. */
export function pickOwners(
  draft: SleeperDraft,
  tradedPicks: readonly SleeperTradedPick[],
): Map<number, PickOwner> {
  const teams = positiveInt(draft.settings?.["teams"]);
  const rounds = positiveInt(draft.settings?.["rounds"]);
  const newOwner = new Map(tradedPicks.map((t) => [`${t.round}-${t.roster_id}`, t.owner_id]));
  const owners = new Map<number, PickOwner>();
  for (let round = 1; round <= rounds; round++) {
    for (let slot = 1; slot <= teams; slot++) {
      const raw = draft.slot_to_roster_id?.[String(slot)];
      const original = typeof raw === "number" ? raw : null;
      const rosterId =
        original === null ? null : (newOwner.get(`${round}-${original}`) ?? original);
      owners.set(pickNumberFor(draft, round, slot), { slot, rosterId });
    }
  }
  return owners;
}

/** First pick that has not been made; pre-filled keeper picks are skipped. */
export function currentPickNumber(picks: readonly SleeperDraftPick[]): number {
  const made = new Set(picks.map((p) => p.pick_no));
  let n = 1;
  while (made.has(n)) n++;
  return n;
}

/** True when the pick belongs to the user's roster (or slot when roster ids are unknown). */
function ownedBySlot(draft: SleeperDraft, owner: PickOwner | undefined, userSlot: number): boolean {
  if (!owner) return false;
  const raw = draft.slot_to_roster_id?.[String(userSlot)];
  return typeof raw === "number" ? owner.rosterId === raw : owner.slot === userSlot;
}

export function isUserOnClock(
  draft: SleeperDraft,
  picks: readonly SleeperDraftPick[],
  tradedPicks: readonly SleeperTradedPick[],
  userSlot: number,
): boolean {
  return ownedBySlot(draft, pickOwners(draft, tradedPicks).get(currentPickNumber(picks)), userSlot);
}

/**
 * The user's first open pick AFTER the current one. While the user is on the
 * clock this is the following pick, so survival odds answer "is he still there
 * if I wait?". Null when the user has no later pick.
 */
export function nextUserPick(
  draft: SleeperDraft,
  picks: readonly SleeperDraftPick[],
  tradedPicks: readonly SleeperTradedPick[],
  userSlot: number,
): number | null {
  const owners = pickOwners(draft, tradedPicks);
  const made = new Set(picks.map((p) => p.pick_no));
  for (let n = currentPickNumber(picks) + 1; n <= owners.size; n++) {
    if (!made.has(n) && ownedBySlot(draft, owners.get(n), userSlot)) return n;
  }
  return null;
}

/** Open picks before `pickNo`, counted from the pick on the clock (keepers do not count). */
export function openPicksBefore(picks: readonly SleeperDraftPick[], pickNo: number): number[] {
  const made = new Set(picks.map((p) => p.pick_no));
  const open: number[] = [];
  for (let n = currentPickNumber(picks); n < pickNo; n++) if (!made.has(n)) open.push(n);
  return open;
}
