import { SleeperDraft, SleeperDraftPick, SleeperTradedPick } from "../../../core/models";
import { currentPickNumber, nextUserPick, pickNumberFor, pickOwners } from "./pick-order.util";

/** 12-team draft where draft slot N belongs to roster 100 + N. */
function draft(type: string, settings: Record<string, number> = {}): SleeperDraft {
  return {
    draft_id: "d",
    league_id: "l",
    type,
    settings: { teams: 12, rounds: 5, ...settings },
    slot_to_roster_id: Object.fromEntries(
      Array.from({ length: 12 }, (_, i) => [String(i + 1), 101 + i]),
    ),
  };
}
const made = (...pickNos: number[]): SleeperDraftPick[] =>
  pickNos.map((n) => ({ pick_no: n, round: 1, player_id: `p${n}` }));
const upTo = (n: number) => made(...Array.from({ length: n }, (_, i) => i + 1));
const trade = (round: number, from: number, to: number): SleeperTradedPick => ({
  season: "2026",
  round,
  roster_id: from,
  previous_owner_id: from,
  owner_id: to,
});

describe("pick order", () => {
  it("looks at the following pick while the user is on the clock", () => {
    expect(nextUserPick(draft("snake"), [], [], 1)).toBe(24);
  });

  it("returns the upcoming pick while others are on the clock", () => {
    expect(nextUserPick(draft("snake"), upTo(1), [], 5)).toBe(5);
  });

  it("follows linear drafts", () => {
    expect(nextUserPick(draft("linear"), upTo(3), [], 3)).toBe(15);
  });

  it("skips a traded-away pick and uses an acquired one", () => {
    const d = draft("linear");
    expect(nextUserPick(d, upTo(3), [trade(2, 103, 109)], 3)).toBe(27);
    expect(nextUserPick(d, upTo(3), [trade(1, 107, 103)], 3)).toBe(7);
  });

  it("supports third-round reversal", () => {
    const d = draft("snake", { reversal_round: 3 });
    // Slot 1: 1.01, 2.12, 3.12, 4.01, 5.12
    expect([1, 2, 3, 4, 5].map((r) => pickNumberFor(d, r, 1))).toEqual([1, 24, 36, 37, 60]);
  });

  it("uses the first open pick when keepers fill later picks", () => {
    const picks = made(1, 2, 20, 30);
    expect(currentPickNumber(picks)).toBe(3);
    expect(nextUserPick(draft("snake"), [...made(1, 2), ...made(5)], [], 5)).toBe(20);
  });

  it("returns null when the user has no pick left", () => {
    expect(nextUserPick(draft("linear"), upTo(51), [], 3)).toBeNull();
  });

  it("works without roster ids (direct draft link)", () => {
    const d = { ...draft("snake"), slot_to_roster_id: undefined };
    expect(nextUserPick(d, [], [], 1)).toBe(24);
  });

  it("lists the owner of every pick after trades", () => {
    const owners = pickOwners(draft("linear"), [trade(1, 107, 103)]);
    expect(owners.get(7)).toEqual({ slot: 7, rosterId: 103 });
    expect(owners.get(8)).toEqual({ slot: 8, rosterId: 108 });
    expect(owners.size).toBe(60);
  });
});
