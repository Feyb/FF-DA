import type { LeagueRoster, SleeperDraft, SleeperTradedPick } from "../../core/models";

type Order = Record<string, number>;

const complete = (order: Order, teams: number): boolean =>
  Object.keys(order).length === teams &&
  Array.from({ length: teams }, (_, i) => order[String(i + 1)]).every(
    (id) => typeof id === "number",
  ) &&
  new Set(Object.values(order)).size === teams;

export const teamsOf = (draft: SleeperDraft): number =>
  Number(draft.settings?.["teams"]) || Object.keys(draft.slot_to_roster_id ?? {}).length;

/** The roster in each slot, or null while the league has not set the whole order. */
export function draftOrder(
  draft: SleeperDraft,
  rosters: readonly LeagueRoster[] | null,
): Order | null {
  const teams = teamsOf(draft);
  if (teams === 0) return null;
  const slotByManager = draft.draft_order ?? {};
  const hasManagers = Object.keys(slotByManager).length > 0;

  const bySlot = draft.slot_to_roster_id ?? {};
  if (complete(bySlot, teams)) {
    // Sleeper can number the slots before anyone has set an order.
    const isNumbering = Object.entries(bySlot).every(([slot, id]) => Number(slot) === id);
    if (hasManagers || !isNumbering || draft.status !== "pre_draft") return bySlot;
  }

  if (!rosters || !hasManagers) return null;
  const rosterByManager = new Map(rosters.map((r) => [r.owner_id, r.roster_id]));
  const order: Order = {};
  for (const [managerId, slot] of Object.entries(slotByManager)) {
    const rosterId = rosterByManager.get(managerId);
    if (rosterId !== undefined) order[String(slot)] = rosterId;
  }
  const openSlots = Array.from({ length: teams }, (_, i) => String(i + 1)).filter(
    (slot) => order[slot] === undefined,
  );
  const seated = new Set(Object.values(order));
  const unseated = rosters.filter((r) => !seated.has(r.roster_id));
  if (openSlots.length === 1 && unseated.length === 1) order[openSlots[0]] = unseated[0].roster_id;
  return complete(order, teams) ? order : null;
}

export const tradesForSeason = (
  trades: readonly SleeperTradedPick[],
  season: string | undefined,
): SleeperTradedPick[] => trades.filter((trade) => !season || trade.season === season);
