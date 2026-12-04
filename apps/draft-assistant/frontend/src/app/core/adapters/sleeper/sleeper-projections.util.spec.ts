import { parseSleeperProjections, teamsWithGames } from "./sleeper-projections.util";

describe("sleeper-projections.util", () => {
  it("parses the array shape with team/opponent and numeric stats only", () => {
    const map = parseSleeperProjections([
      {
        player_id: "4046",
        team: "KC",
        opponent: "DEN",
        stats: { pts_half_ppr: 18.2, pass_yd: 270, note: "x" },
      },
      { player_id: 99, stats: null },
      { stats: { pass_yd: 1 } },
      "junk",
    ]);
    expect(map.size).toBe(2);
    expect(map.get("4046")).toEqual({
      playerId: "4046",
      team: "KC",
      opponent: "DEN",
      stats: { pts_half_ppr: 18.2, pass_yd: 270 },
    });
    expect(map.get("99")?.stats).toEqual({});
  });

  it("parses the keyed-object shape", () => {
    const map = parseSleeperProjections({ "1": { rec: 4 }, "2": 5 });
    expect(map.size).toBe(1);
    expect(map.get("1")).toEqual({ playerId: "1", team: null, opponent: null, stats: { rec: 4 } });
  });

  it("returns an empty map for unexpected payloads", () => {
    expect(parseSleeperProjections(null).size).toBe(0);
    expect(parseSleeperProjections("oops").size).toBe(0);
  });

  it("derives teams with games, or null when opponents are unknown", () => {
    const withOpp = parseSleeperProjections([
      { player_id: "1", team: "KC", opponent: "DEN", stats: {} },
    ]);
    expect(teamsWithGames(withOpp)).toEqual(new Set(["KC", "DEN"]));
    expect(teamsWithGames(parseSleeperProjections({ "1": { rec: 1 } }))).toBeNull();
  });
});
