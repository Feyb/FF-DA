import { LineupSuggestionService } from "./lineup-suggestion.service";
import { PlayerMatchup, TeamViewPlayer } from "../models";

function player(id: string, position: string, extra: Partial<TeamViewPlayer> = {}): TeamViewPlayer {
  return {
    playerId: id,
    fullName: id,
    firstName: id,
    lastName: id,
    position,
    team: "SF",
    age: null,
    college: null,
    rookie: false,
    rookieYear: null,
    yearsExp: null,
    injuryStatus: null,
    ktcValue: null,
    ktcRank: null,
    ktcPositionalRank: null,
    ktcOverallTier: null,
    ktcPositionalTier: null,
    sleeperRank: null,
    flockAverageTier: null,
    flockAveragePositionalTier: null,
    flockAveragePositionalRank: null,
    averageRank: null,
    combinedTier: null,
    combinedPositionalTier: null,
    adpRank: null,
    adpDelta: null,
    valueGap: null,
    fpAdpRank: null,
    ...extra,
  };
}

function matchup(id: string, rank: number | null, onBye = false): PlayerMatchup {
  return {
    playerId: id,
    opponentTeam: onBye ? null : "NYG",
    onBye,
    defenseRank: rank,
    curAvgPtsAllowed: null,
    prevAvgPtsAllowed: null,
    grade: null,
  };
}

describe("LineupSuggestionService.buildSuggestions", () => {
  const svc = new LineupSuggestionService();

  it("never suggests an injured (Out) bench player, even with a much easier matchup", () => {
    const wr2 = player("wr2", "WR");
    const hurt = player("hurt", "WR", { injuryStatus: "Out" });
    const matchups = new Map([
      ["wr2", matchup("wr2", 28)],
      ["hurt", matchup("hurt", 1)],
    ]);
    expect(svc.buildSuggestions([wr2], [hurt], matchups, null)).toEqual([]);
    expect(
      svc.buildSuggestions(
        [wr2],
        [hurt],
        matchups,
        new Map([
          ["wr2", 14],
          ["hurt", 0],
        ]),
      ),
    ).toEqual([]);
  });

  it("does not bench a better player for an easier matchup alone (no projections)", () => {
    const wr2 = player("wr2", "WR", { ktcValue: 7000 });
    const wr6 = player("wr6", "WR", { ktcValue: 1500 });
    const matchups = new Map([
      ["wr2", matchup("wr2", 30)],
      ["wr6", matchup("wr6", 1)],
    ]);
    expect(svc.buildSuggestions([wr2], [wr6], matchups, null)).toEqual([]);
  });

  it("follows projections and requires a meaningful edge", () => {
    const starter = player("s", "WR");
    const benchA = player("a", "WR");
    const matchups = new Map<string, PlayerMatchup>();
    expect(
      svc.buildSuggestions(
        [starter],
        [benchA],
        matchups,
        new Map([
          ["s", 10],
          ["a", 11],
        ]),
      ),
    ).toEqual([]);
    const res = svc.buildSuggestions(
      [starter],
      [benchA],
      matchups,
      new Map([
        ["s", 8],
        ["a", 12.5],
      ]),
    );
    expect(res.length).toBe(1);
    expect(res[0].toStart.playerId).toBe("a");
  });

  it("replaces an Out starter with the best healthy bench player", () => {
    const starter = player("s", "RB", { injuryStatus: "IR" });
    const weak = player("weak", "RB", { ktcValue: 1000 });
    const good = player("good", "RB", { ktcValue: 5000 });
    const res = svc.buildSuggestions([starter], [weak, good], new Map(), null);
    expect(res.map((r) => r.toStart.playerId)).toEqual(["good"]);
    expect(res[0].reason).toContain("IR");
  });

  it("does not suggest the same bench player for two starter slots", () => {
    const s1 = player("s1", "WR", { injuryStatus: "Out" });
    const s2 = player("s2", "WR", { injuryStatus: "Out" });
    const b = player("b", "WR");
    const res = svc.buildSuggestions([s1, s2], [b], new Map(), null);
    expect(res.length).toBe(1);
  });

  it("replaces a starter on bye but skips bench players on bye", () => {
    const starter = player("s", "TE");
    const byeBench = player("bye", "TE");
    const ok = player("ok", "TE");
    const matchups = new Map([
      ["s", matchup("s", null, true)],
      ["bye", matchup("bye", null, true)],
      ["ok", matchup("ok", 10)],
    ]);
    const res = svc.buildSuggestions(
      [starter],
      [byeBench, ok],
      matchups,
      new Map([
        ["s", 0],
        ["bye", 0],
        ["ok", 6],
      ]),
    );
    expect(res.map((r) => r.toStart.playerId)).toEqual(["ok"]);
  });
});
