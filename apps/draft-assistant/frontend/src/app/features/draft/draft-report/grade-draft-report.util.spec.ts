import { gradeDraftReport } from "./grade-draft-report.util";

const row = (playerId: string, position: string, rookie: boolean) => ({
  playerId,
  fullName: playerId,
  position,
  rookie,
  age: 23,
});

describe("gradeDraftReport (REQ-DG-17)", () => {
  const data = {
    draft: {
      draft_id: "d",
      league_id: "",
      settings: { teams: 2 },
      slot_to_roster_id: { 1: 1, 2: 2 },
    },
    picks: [
      { player_id: "kid1", roster_id: 1, round: 1, pick_no: 1 },
      { player_id: "kid2", roster_id: 2, round: 1, pick_no: 2 },
    ],
    rows: [row("vet", "QB", false), row("kid1", "RB", true), row("kid2", "WR", true)],
    valueByPlayer: new Map([
      ["vet", 100],
      ["kid1", 40],
      ["kid2", 30],
    ]),
    rosterDisplayNames: {},
    rosterPositions: ["QB", "RB", "WR"],
    userRosterId: 1,
    leagueRosters: [],
  };

  it("compares rookie picks with rookies only", () => {
    const report = gradeDraftReport({ ...data, rookiePool: true });
    expect(report.kind).toBe("rookie");
    // Both teams took the best rookie left, so neither gained nor lost value.
    expect(report.kind === "rookie" && report.teams.map((t) => t.slotSurplus)).toEqual([0, 0]);
  });

  it("grades other drafts by lineup and value", () => {
    const report = gradeDraftReport({ ...data, rookiePool: false });
    expect(report.kind === "lineup" && report.teams.map((t) => [t.name, t.lineupStrength])).toEqual(
      [
        ["Roster 1", 40],
        ["Roster 2", 30],
      ],
    );
  });
});
