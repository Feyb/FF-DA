/// <reference types="jasmine" />

import {
  buildConsensusRanks,
  buildStartingLineup,
  buildTeamSummary,
  findValueAndReach,
  gradeDraft,
  GradedPick,
  GradePlayer,
  GradePosition,
  gradedStarterSlots,
  isDraftReportAvailable,
  letterGrade,
  pickLabel,
  positionalBalance,
  zScores,
} from "./draft-grade.util";

const lp = (playerId: string, position: GradePosition, value: number) => ({
  playerId,
  fullName: playerId.toUpperCase(),
  position,
  value,
});

describe("draft-grade.util", () => {
  describe("zScores", () => {
    it("standardises to mean 0 / population sd 1", () => {
      const z = zScores([1, 2, 3]);
      expect(z[0]).toBeCloseTo(-1.2247, 3);
      expect(z[1]).toBeCloseTo(0, 6);
      expect(z[2]).toBeCloseTo(1.2247, 3);
    });

    it("returns zeros for zero spread or a single value", () => {
      expect(zScores([5, 5, 5])).toEqual([0, 0, 0]);
      expect(zScores([7])).toEqual([0]);
      expect(zScores([])).toEqual([]);
    });
  });

  describe("letterGrade", () => {
    it("maps z-scores to the documented cutoffs", () => {
      expect(letterGrade(2)).toBe("A+");
      expect(letterGrade(1.5)).toBe("A+");
      expect(letterGrade(1.2)).toBe("A");
      expect(letterGrade(0.8)).toBe("A-");
      expect(letterGrade(0.5)).toBe("B+");
      expect(letterGrade(0.1)).toBe("B");
      expect(letterGrade(0)).toBe("B-");
      expect(letterGrade(-0.3)).toBe("C+");
      expect(letterGrade(-0.6)).toBe("C");
      expect(letterGrade(-1)).toBe("C-");
      expect(letterGrade(-1.3)).toBe("D");
      expect(letterGrade(-1.6)).toBe("F");
    });
  });

  describe("pickLabel", () => {
    it("formats round.pick-in-round with 2-digit padding", () => {
      expect(pickLabel(4, 31, 10)).toBe("4.01");
      expect(pickLabel(4, 37, 10)).toBe("4.07");
      expect(pickLabel(1, 12, 12)).toBe("1.12");
      expect(pickLabel(2, 3, 0)).toBe("2.01");
    });
  });

  describe("isDraftReportAvailable", () => {
    it("requires one full round of picks", () => {
      expect(isDraftReportAvailable(9, 10)).toBeFalse();
      expect(isDraftReportAvailable(10, 10)).toBeTrue();
      expect(isDraftReportAvailable(5, 0)).toBeFalse();
    });
  });

  describe("buildConsensusRanks", () => {
    it("ranks by value desc and skips unvalued players", () => {
      const ranks = buildConsensusRanks([
        { playerId: "a", value: 50 },
        { playerId: "b", value: null },
        { playerId: "c", value: 90 },
        { playerId: "d", value: 50 },
      ]);
      expect(ranks.get("c")).toBe(1);
      expect(ranks.get("a")).toBe(2);
      expect(ranks.get("d")).toBe(3);
      expect(ranks.has("b")).toBeFalse();
    });
  });

  describe("starting lineup", () => {
    it("ignores K/DEF/IDP/BN slots and orders flex slots most-restrictive first", () => {
      expect(
        gradedStarterSlots(["SUPER_FLEX", "QB", "K", "FLEX", "DEF", "REC_FLEX", "DL", "BN", "WR"]),
      ).toEqual(["QB", "WR", "REC_FLEX", "FLEX", "SUPER_FLEX"]);
    });

    it("fills fixed slots first, then flex with the best remaining eligible player", () => {
      const lineup = buildStartingLineup(
        [
          lp("qb1", "QB", 90),
          lp("qb2", "QB", 70),
          lp("rb1", "RB", 80),
          lp("rb2", "RB", 60),
          lp("wr1", "WR", 75),
          lp("te1", "TE", 40),
        ],
        ["QB", "RB", "WR", "TE", "FLEX", "SUPER_FLEX"],
      );
      expect(lineup.map((s) => [s.slot, s.playerId])).toEqual([
        ["QB", "qb1"],
        ["RB", "rb1"],
        ["WR", "wr1"],
        ["TE", "te1"],
        ["FLEX", "rb2"],
        ["SUPER_FLEX", "qb2"],
      ]);
    });

    it("leaves empty slots at value 0 and reports balance", () => {
      const lineup = buildStartingLineup([lp("rb1", "RB", 50)], ["QB", "RB", "RB", "TE"]);
      expect(lineup.reduce((s, l) => s + l.value, 0)).toBe(50);
      expect(positionalBalance(lineup)).toEqual([
        { slot: "QB", needed: 1, filled: 0 },
        { slot: "RB", needed: 2, filled: 1 },
        { slot: "TE", needed: 1, filled: 0 },
      ]);
    });
  });

  describe("buildTeamSummary", () => {
    const bestValue = {
      playerId: "x",
      fullName: "Joe Value",
      position: "WR" as const,
      pickNo: 37,
      pickLabel: "4.07",
      value: 50,
      consensusRank: 20,
      pickDelta: 17,
    };
    const fullBalance = [
      { slot: "QB", needed: 1, filled: 1 },
      { slot: "TE", needed: 1, filled: 1 },
    ];

    it("names the strong room, the thin spot and the best value", () => {
      expect(
        buildTeamSummary({
          positionZ: { QB: 0, RB: 1.2, WR: 0.1, TE: -1 },
          balance: fullBalance,
          neededPositions: ["QB", "RB", "WR", "TE"],
          bestValue,
        }),
      ).toBe("Strong RB room, thin at TE, best value: Joe Value at 4.07");
    });

    it("prefers an unfilled fixed starter over a thin group", () => {
      expect(
        buildTeamSummary({
          positionZ: { QB: -2, RB: 0, WR: 0, TE: 0 },
          balance: [{ slot: "TE", needed: 1, filled: 0 }],
          neededPositions: ["QB", "RB", "WR", "TE"],
          bestValue: null,
        }),
      ).toBe("No starting TE");
    });

    it("falls back to 'Balanced draft'", () => {
      expect(
        buildTeamSummary({
          positionZ: { QB: 0.1, RB: 0, WR: 0, TE: -0.1 },
          balance: fullBalance,
          neededPositions: ["QB", "RB", "WR", "TE"],
          bestValue: null,
        }),
      ).toBe("Balanced draft");
    });
  });

  it("judges value and reach relative to the pick number", () => {
    const pick = (pickNo: number, consensusRank: number): GradedPick => ({
      playerId: `p${pickNo}`,
      fullName: `p${pickNo}`,
      position: "WR",
      pickNo,
      pickLabel: "",
      value: 1,
      consensusRank,
      pickDelta: pickNo - consensusRank,
    });
    const out = findValueAndReach(
      [pick(2, 1), pick(30, 15), pick(35, 60), pick(150, 120), pick(160, 210)],
      new Set(),
      12,
    );
    expect(out.bestValue?.pickNo).toBe(30); // 15 of 30 beats 30 of 150
    expect(out.biggestReach?.pickNo).toBe(35); // 25 of 35 beats 50 of 160
  });

  describe("gradeDraft", () => {
    const player = (
      id: string,
      position: GradePosition,
      value: number,
      consensusRank: number,
    ): [string, GradePlayer] => [
      id,
      { playerId: id, fullName: id.toUpperCase(), position, value, consensusRank },
    ];
    const players = new Map<string, GradePlayer>([
      player("qbA", "QB", 100, 1),
      player("rbA", "RB", 90, 2),
      player("qbB", "QB", 60, 3),
      player("rbB", "RB", 40, 4),
      player("wrC", "WR", 30, 5),
      player("teC", "TE", 10, 6),
    ]);
    const teams = [
      { key: "r1", name: "Alpha", isUser: false },
      { key: "r2", name: "Bravo", isUser: true },
      { key: "r3", name: "Charlie", isUser: false },
    ];

    it("scores, grades, sorts and picks value/reach per team", () => {
      const result = gradeDraft({
        teams,
        picks: [
          { teamKey: "r3", playerId: "teC", pickNo: 1, round: 1 }, // reach: rank 6 at 1
          { teamKey: "r2", playerId: "qbB", pickNo: 2, round: 1 },
          { teamKey: "r1", playerId: "qbA", pickNo: 3, round: 1 },
          { teamKey: "r1", playerId: "rbA", pickNo: 4, round: 2 },
          { teamKey: "r2", playerId: "rbB", pickNo: 5, round: 2 },
          { teamKey: "r3", playerId: "wrC", pickNo: 6, round: 2 },
          { teamKey: "r3", playerId: "unknown-kicker", pickNo: 7, round: 3 },
        ],
        players,
        rosterPositions: ["QB", "RB", "WR", "TE", "K"],
        teamsCount: 3,
      });

      expect(result.map((t) => t.teamKey)).toEqual(["r1", "r2", "r3"]);
      const [alpha, bravo, charlie] = result;
      expect(alpha.totalValue).toBe(190);
      expect(alpha.lineupStrength).toBe(190);
      expect(alpha.grade).toMatch(/^A/);
      // qbA (rank 1 at pick 3) and rbA (rank 2 at pick 4) are both +2; earliest pick wins ties.
      expect(alpha.bestValue?.playerId).toBe("qbA");
      expect(charlie.grade).toMatch(/^[CDF]/);
      expect(charlie.biggestReach?.playerId).toBe("teC");
      expect(charlie.biggestReach?.pickDelta).toBe(-5);
      expect(charlie.picks.length).toBe(2);
      expect(bravo.isUser).toBeTrue();
      expect(alpha.score).toBeCloseTo(0.6 * alpha.lineupZ + 0.4 * alpha.valueZ, 9);
      expect(alpha.balance.find((b) => b.slot === "WR")).toEqual({
        slot: "WR",
        needed: 1,
        filled: 0,
      });
    });

    it("does not judge keepers as value or reach", () => {
      const [team] = gradeDraft({
        teams: [teams[0]],
        picks: [{ teamKey: "r1", playerId: "teC", pickNo: 1, round: 1, isKeeper: true }],
        players,
        rosterPositions: ["TE"],
        teamsCount: 1,
      });
      expect(team.biggestReach).toBeNull();
      expect(team.totalValue).toBe(10);
      expect(team.grade).toBe("B-"); // single team → z = 0
    });

    it("returns an empty list without teams", () => {
      expect(
        gradeDraft({ teams: [], picks: [], players, rosterPositions: [], teamsCount: 0 }),
      ).toEqual([]);
    });
  });
});
