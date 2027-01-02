/// <reference types="jasmine" />

import type { SleeperDraft, SleeperDraftPick, SleeperTradedPick } from "../../../core/models";
import { starterSlotsOf, upcomingPicks } from "./likely-picks.util";

/** Four teams; roster 10 + slot, user "u" + slot. */
const draft: SleeperDraft = {
  draft_id: "d",
  league_id: "l",
  season: "2026",
  type: "snake",
  status: "drafting",
  settings: { teams: 4, rounds: 3, slots_qb: 1, slots_rb: 2, slots_super_flex: 1, slots_bn: 5 },
  slot_to_roster_id: { "1": 11, "2": 12, "3": 13, "4": 14 },
  draft_order: { u1: 1, u2: 2, u3: 3, u4: 4 },
};
const made = (count: number): SleeperDraftPick[] =>
  Array.from({ length: count }, (_, i) => ({ pick_no: i + 1, round: 1, player_id: `p${i + 1}` }));
const upcoming = (
  count: number,
  userSlot: number | null,
  traded: SleeperTradedPick[] = [],
  info: SleeperDraft = draft,
) => upcomingPicks(info, made(count), traded, userSlot).map((p) => [p.pickNo, p.slot]);

describe("upcoming picks (REQ-LP)", () => {
  it("REQ-LP-06: holds the pick on the clock and those before the user's next turn", () => {
    expect(upcoming(1, 1)).toEqual([
      [2, 2],
      [3, 3],
      [4, 4],
      [5, 4],
      [6, 3],
      [7, 2],
    ]);
  });

  it("REQ-LP-06: leaves out the user's own pick on the clock", () => {
    expect(upcoming(2, 3)).toEqual([
      [4, 4],
      [5, 4],
    ]);
  });

  it("REQ-LP-06: holds only the pick on the clock when the user has no turn left", () => {
    expect(upcoming(9, 1)).toEqual([[10, 2]]);
    expect(upcoming(1, null)).toEqual([[2, 2]]);
    expect(upcoming(12, 1)).toEqual([]);
    expect(upcoming(3, 1, [], { ...draft, status: "complete" })).toEqual([]);
  });

  it("REQ-LP-07: a traded pick belongs to its new owner", () => {
    const traded = [
      { season: "2026", round: 1, roster_id: 13, previous_owner_id: 13, owner_id: 12 },
    ];
    expect(upcoming(1, 4, traded)).toEqual([
      [2, 2],
      [3, 2],
    ]);
    expect(upcomingPicks(draft, made(1), traded, 4)[1].rosterId).toBe(12);
  });

  it("works for a draft without rosters", () => {
    expect(upcoming(1, 4, [], { ...draft, slot_to_roster_id: undefined })).toEqual([
      [2, 2],
      [3, 3],
    ]);
  });
});

describe("starting spots (REQ-LP-03)", () => {
  it("come from the league, or from the draft without one", () => {
    expect(starterSlotsOf(draft, { roster_positions: ["QB", "RB", "RB", "FLEX", "BN"] })).toEqual({
      QB: 1,
      RB: 2,
      FLEX: 1,
      BN: 1,
    });
    expect(starterSlotsOf(draft, null)).toEqual(
      jasmine.objectContaining({ QB: 1, RB: 2, SUPER_FLEX: 1 }),
    );
  });
});
