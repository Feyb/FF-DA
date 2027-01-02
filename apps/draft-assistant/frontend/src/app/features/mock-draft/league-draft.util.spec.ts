/// <reference types="jasmine" />

import type { LeagueRoster, SleeperDraft } from "../../core/models";
import { draftOrder, tradesForSeason } from "./league-draft.util";

const rosters = [
  { roster_id: 1, owner_id: "anna" },
  { roster_id: 2, owner_id: "ben" },
  { roster_id: 3, owner_id: "cleo" },
  { roster_id: 4, owner_id: "dan" },
] as LeagueRoster[];
const draft = (overrides: Partial<SleeperDraft>): SleeperDraft => ({
  draft_id: "d",
  league_id: "l",
  status: "pre_draft",
  settings: { teams: 4, rounds: 4 },
  ...overrides,
});

describe("draftOrder", () => {
  const order = { "1": 3, "2": 1, "3": 4, "4": 2 };

  it("REQ-MD-25: takes the team of each slot", () => {
    expect(draftOrder(draft({ slot_to_roster_id: order }), null)).toEqual(order);
  });

  it("REQ-MD-25: finds the teams by their managers when Sleeper has only an order of managers", () => {
    const draft_order = { cleo: 1, anna: 2, dan: 3, ben: 4 };
    expect(draftOrder(draft({ draft_order }), rosters)).toEqual(order);
    expect(draftOrder(draft({ draft_order }), null)).toBeNull();
  });

  it("REQ-MD-25: the one team without a manager gets the slot that is left", () => {
    const orphan = rosters.map((r) => (r.roster_id === 4 ? { ...r, owner_id: null } : r));
    expect(draftOrder(draft({ draft_order: { cleo: 1, anna: 2, ben: 4 } }), orphan)).toEqual(order);
    expect(draftOrder(draft({ draft_order: { cleo: 1, anna: 2 } }), orphan)).toBeNull();
  });

  it("REQ-MD-25: slot N for roster N is no order until Sleeper knows one of the managers", () => {
    const unset = { "1": 1, "2": 2, "3": 3, "4": 4 };
    expect(draftOrder(draft({ slot_to_roster_id: unset }), rosters)).toBeNull();
    expect(draftOrder(draft({ slot_to_roster_id: unset, status: "drafting" }), rosters)).toEqual(
      unset,
    );
    const draft_order = { anna: 1, ben: 2, cleo: 3, dan: 4 };
    expect(draftOrder(draft({ slot_to_roster_id: unset, draft_order }), rosters)).toEqual(unset);
  });

  it("REQ-MD-25: an order with a missing or repeated team does not count", () => {
    expect(draftOrder(draft({ slot_to_roster_id: { "1": 3, "2": 1 } }), null)).toBeNull();
    expect(draftOrder(draft({ slot_to_roster_id: { ...order, "4": 3 } }), null)).toBeNull();
  });
});

describe("tradesForSeason", () => {
  it("REQ-MD-26: only trades of this draft's season count", () => {
    const trade = (season: string) => ({
      season,
      round: 1,
      roster_id: 1,
      previous_owner_id: 1,
      owner_id: 2,
    });
    expect(tradesForSeason([trade("2026"), trade("2027")], "2027")).toEqual([trade("2027")]);
  });
});
