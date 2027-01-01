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
    fpDetails: null,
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

describe("LineupSuggestionService.buildStartSitPlan", () => {
  const service = new LineupSuggestionService();
  const bye = (playerId: string): PlayerMatchup => ({
    playerId,
    opponentTeam: null,
    onBye: true,
    defenseRank: null,
    curAvgPtsAllowed: null,
    prevAvgPtsAllowed: null,
    grade: null,
  });
  const base = {
    rosterPositions: ["QB", "BN"],
    starterIds: ["a"],
    players: [player("a", "QB"), player("b", "QB", { team: "BUF" })],
    matchups: new Map<string, PlayerMatchup>(),
    consensusValues: new Map<string, number>(),
  };

  it("scores with the same projected points as the swap suggestions", () => {
    const { plan, source } = service.buildStartSitPlan({
      ...base,
      projections: new Map([
        ["a", 12],
        ["b", 10],
      ]),
    });
    expect(source).toBe("projections");
    expect(plan.current[0].player?.score).toBe(12);
    expect(plan.swaps).toEqual([]);
  });

  it("flags a starter on a confirmed bye and starts the backup", () => {
    const { plan } = service.buildStartSitPlan({
      ...base,
      projections: new Map([
        ["a", 18],
        ["b", 6],
      ]),
      matchups: new Map([["a", bye("a")]]),
    });
    expect(plan.flaggedStarters[0]?.zeroReason).toBe("bye");
    expect(plan.optimal[0].player?.playerId).toBe("b");
  });

  it("zeroes unavailable starters with the shared injury rules (e.g. COV)", () => {
    const { plan } = service.buildStartSitPlan({
      ...base,
      players: [player("a", "QB", { injuryStatus: "COV" }), player("b", "QB")],
      projections: new Map([
        ["a", 18],
        ["b", 6],
      ]),
    });
    expect(plan.flaggedStarters[0]?.zeroReason).toBe("injury");
    expect(plan.optimal[0].player?.playerId).toBe("b");
  });

  it("passes kickoff times on, but proposes a new order only for projected points", () => {
    const at = (playerId: string, kickoff: string): [string, PlayerMatchup] => [
      playerId,
      { ...bye(playerId), onBye: false, kickoff },
    ];
    const scores = new Map([
      ["late", 14],
      ["early", 12],
      ["bench", 8],
    ]);
    const input = {
      rosterPositions: ["WR", "FLEX", "BN"],
      starterIds: ["late", "early"],
      players: [player("late", "WR"), player("early", "WR"), player("bench", "RB")],
      matchups: new Map([
        at("late", "2999-01-05T01:15:00.000Z"),
        at("early", "2999-01-03T18:00:00.000Z"),
        at("bench", "2999-01-05T01:15:00.000Z"),
      ]),
    };
    const projected = service.buildStartSitPlan({
      ...input,
      projections: scores,
      consensusValues: new Map(),
    });
    expect(projected.plan.orderChanges.length).toBe(1);
    const consensus = service.buildStartSitPlan({
      ...input,
      projections: null,
      consensusValues: scores,
    });
    expect(consensus.plan.orderChanges).toEqual([]);
  });

  it("falls back to consensus values when projections are unavailable", () => {
    const { plan, source } = service.buildStartSitPlan({
      ...base,
      projections: null,
      consensusValues: new Map([
        ["a", 3000],
        ["b", 5000],
      ]),
    });
    expect(source).toBe("consensus");
    expect(plan.swaps[0].start.playerId).toBe("b");
    expect(plan.swaps[0].gain).toBe(2000);
  });
});
