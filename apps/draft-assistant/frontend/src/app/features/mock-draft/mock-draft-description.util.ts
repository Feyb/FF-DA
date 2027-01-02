import type { SleeperDraft, SleeperDraftPick, SleeperTradedPick } from "../../core/models";
import { pickOwners } from "../draft/utils/pick-order.util";
import type { MockDraftSettings } from "./mock-draft-engine.util";

type SeatedDraft = SleeperDraft & Required<Pick<SleeperDraft, "slot_to_roster_id">>;

export interface DraftSituation {
  /** Teams and rounds come from the settings of the mock, a missing type from its mode. */
  draft: Pick<SeatedDraft, "type" | "settings" | "slot_to_roster_id">;
  /** Only the trades for the season of this draft: the season of a trade is not checked. */
  tradedPicks?: readonly SleeperTradedPick[];
  /** Picks without `is_keeper` are ignored, so all picks of a running draft can be passed. */
  keepers?: readonly SleeperDraftPick[];
  /** The team that the user drafts for. Without it the slot in the settings decides. */
  userRosterId?: number | null;
}

export interface MockDraftDescription {
  draft: SeatedDraft;
  tradedPicks: readonly SleeperTradedPick[];
  keepers: readonly SleeperDraftPick[];
  userSlot: number | null;
  /** Whether slots and roster IDs are those of the league. */
  hasLeagueOrder: boolean;
}

/** Whether the order has one roster for each slot of the mock, and no more. */
function situationFits({ draft }: DraftSituation, teams: number): boolean {
  const order = draft.slot_to_roster_id;
  const rosters = Array.from({ length: teams }, (_, i) => order[String(i + 1)]);
  return (
    Object.keys(order).length === teams &&
    rosters.every((id) => typeof id === "number") &&
    new Set(rosters).size === teams
  );
}

export function describeMockDraft(
  { teams, rounds, mode }: Pick<MockDraftSettings, "teams" | "rounds" | "mode">,
  situation: DraftSituation | null,
): MockDraftDescription {
  const used = situation && situationFits(situation, teams) ? situation : null;
  const draft: SeatedDraft = {
    draft_id: "mock",
    league_id: "",
    type: used?.draft.type ?? (mode === "rookie" ? "linear" : "snake"),
    settings: { ...used?.draft.settings, teams, rounds },
    slot_to_roster_id:
      used?.draft.slot_to_roster_id ??
      Object.fromEntries(Array.from({ length: teams }, (_, i) => [String(i + 1), i + 1])),
  };
  const tradedPicks = used?.tradedPicks ?? [];
  const owners = pickOwners(draft, tradedPicks);
  const userSeat = Object.entries(draft.slot_to_roster_id).find(
    ([, rosterId]) => rosterId === used?.userRosterId,
  );
  return {
    draft,
    tradedPicks,
    keepers: (used?.keepers ?? [])
      .filter((pick) => pick.is_keeper)
      .map((pick) => ({
        ...pick,
        roster_id: pick.roster_id ?? owners.get(pick.pick_no)?.rosterId ?? null,
      })),
    userSlot: userSeat ? Number(userSeat[0]) : null,
    hasLeagueOrder: used !== null,
  };
}
