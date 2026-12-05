/// <reference types="jasmine" />

import {
  ageMultiplier,
  computeLeagueStrengths,
  mergeRostersWithPicks,
  rankRosterPositions,
  smartNeedTerm,
  StrengthPlayer,
  strengthDepth,
  withoutPlayers,
} from "./roster-strength.util";

const player = (
  playerId: string,
  position: string,
  value: number | null,
  age: number | null = 24,
): StrengthPlayer => ({ playerId, position, value, age });

describe("roster-strength.util", () => {
  describe("ageMultiplier", () => {
    it("is 1 below the position's start age", () => {
      expect(ageMultiplier("RB", 26)).toBe(1);
      expect(ageMultiplier("WR", 28)).toBe(1);
      expect(ageMultiplier("QB", 32)).toBe(1);
    });

    it("discounts 15% per year from the start age with a 50% floor", () => {
      expect(ageMultiplier("RB", 27)).toBeCloseTo(0.85);
      expect(ageMultiplier("RB", 28)).toBeCloseTo(0.7);
      expect(ageMultiplier("RB", 35)).toBe(0.5);
    });

    it("ignores unknown age and non-offensive positions", () => {
      expect(ageMultiplier("RB", null)).toBe(1);
      expect(ageMultiplier("K", 40)).toBe(1);
    });
  });

  describe("strengthDepth", () => {
    it("counts starters + flex share + 1 backup", () => {
      expect(
        strengthDepth(["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "SUPER_FLEX", "BN"]),
      ).toEqual({
        QB: 3,
        RB: 4,
        WR: 4,
        TE: 2,
      });
    });

    it("falls back to a default lineup", () => {
      expect(strengthDepth([])).toEqual({ QB: 2, RB: 4, WR: 4, TE: 2 });
    });
  });

  describe("league ranking", () => {
    const players = new Map(
      [
        player("qbA", "QB", 90),
        player("qbB", "QB", 50),
        player("qbC", "QB", 70),
        player("teA", "TE", 10),
        player("teB", "TE", 60),
        player("teC", "TE", 40),
        player("oldRb", "RB", 80, 30),
        player("youngRb", "RB", 60, 23),
      ].map((p) => [p.playerId, p] as const),
    );
    const rosters = [
      { rosterId: 1, playerIds: ["qbA", "teA", "oldRb"] },
      { rosterId: 2, playerIds: ["qbB", "teB", "youngRb"] },
      { rosterId: 3, playerIds: ["qbC", "teC"] },
    ];

    it("ranks each position against the league, weakest first", () => {
      const strengths = computeLeagueStrengths(rosters, players, ["QB", "RB", "TE"], false);
      const needs = rankRosterPositions(strengths, 1);
      expect(needs[0].position).toBe("TE");
      expect(needs[0].leagueRank).toBe(3);
      expect(needs[0].isNeed).toBeTrue();
      expect(needs.find((n) => n.position === "QB")!.leagueRank).toBe(1);
      expect(needs.find((n) => n.position === "QB")!.isNeed).toBeFalse();
    });

    it("applies the age discount only when asked", () => {
      const noAge = computeLeagueStrengths(rosters, players, ["RB"], false);
      const withAge = computeLeagueStrengths(rosters, players, ["RB"], true);
      expect(rankRosterPositions(noAge, 1).find((n) => n.position === "RB")!.leagueRank).toBe(1);
      // 80 × 0.4 (age 30 = 4 years past 27) = 32 < 60
      expect(rankRosterPositions(withAge, 1).find((n) => n.position === "RB")!.leagueRank).toBe(2);
    });

    it("returns nothing for an unknown roster", () => {
      const strengths = computeLeagueStrengths(rosters, players, [], false);
      expect(rankRosterPositions(strengths, 99)).toEqual([]);
    });
  });

  describe("smartNeedTerm", () => {
    const need = (rankFraction: number) => ({
      position: "RB" as const,
      strength: 0,
      leagueRank: 1,
      teams: 12,
      leagueMedian: 0,
      isNeed: rankFraction > 0.5,
      rankFraction,
    });

    it("boosts the league-worst position by α", () => {
      expect(smartNeedTerm(need(1), 0.2, 0.1)).toBeCloseTo(0.2);
    });

    it("penalises the league-best position by β/2", () => {
      expect(smartNeedTerm(need(0), 0.2, 0.1)).toBeCloseTo(-0.05);
    });

    it("is neutral at the median and for unknown positions", () => {
      expect(smartNeedTerm(need(0.5), 0.2, 0.1)).toBe(0);
      expect(smartNeedTerm(undefined, 0.2, 0.1)).toBe(0);
    });
  });

  it("merges picks into rosters and strips them back out", () => {
    const merged = mergeRostersWithPicks(
      [{ rosterId: 1, playerIds: ["a"] }],
      [
        { roster_id: 1, player_id: "b" },
        { roster_id: 2, player_id: "c" },
        { roster_id: null, player_id: "d" },
      ],
    );
    expect(merged.find((r) => r.rosterId === 1)!.playerIds).toEqual(["a", "b"]);
    expect(merged.find((r) => r.rosterId === 2)!.playerIds).toEqual(["c"]);
    expect(withoutPlayers(merged, new Set(["b", "c"]))[0].playerIds).toEqual(["a"]);
  });
});
