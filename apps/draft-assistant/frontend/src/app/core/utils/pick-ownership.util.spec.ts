import { futurePicksForRoster } from "./pick-ownership.util";

describe("futurePicksForRoster", () => {
  const league = { season: "2026", status: "in_season", settings: { draft_rounds: 2 } } as never;

  it("gives each roster its own picks for the next three seasons", () => {
    const picks = futurePicksForRoster(league, [1, 2], [], 1);
    expect(picks.length).toBe(6);
    expect(picks.every((p) => p.original_roster_id === 1 && p.roster_id === 1)).toBeTrue();
    expect(picks[0].season).toBe("2027");
  });

  it("applies traded picks to both sides", () => {
    const traded = [{ season: "2027", round: 1, roster_id: 2, previous_owner_id: 2, owner_id: 1 }];
    const mine = futurePicksForRoster(league, [1, 2], traded, 1);
    const theirs = futurePicksForRoster(league, [1, 2], traded, 2);
    expect(
      mine.some((p) => p.season === "2027" && p.round === 1 && p.original_roster_id === 2),
    ).toBeTrue();
    expect(theirs.some((p) => p.season === "2027" && p.round === 1)).toBeFalse();
    expect(mine.length).toBe(7);
    expect(theirs.length).toBe(5);
  });
});
