/// <reference types="jasmine" />

import { GradePlayer, GradePosition } from "./draft-grade.util";
import { buildRookieSummary, expectedValueAtPick, gradeRookieDraft } from "./rookie-grade.util";
import { StrengthPlayer } from "../utils/roster-strength.util";

const gp = (
  playerId: string,
  position: GradePosition,
  value: number,
  consensusRank: number,
): GradePlayer => ({ playerId, fullName: playerId, position, value, consensusRank });

describe("rookie-grade.util", () => {
  it("expectedValueAtPick takes the N-th best value and clamps at the pool end", () => {
    expect(expectedValueAtPick([50, 40, 30], 1)).toBe(50);
    expect(expectedValueAtPick([50, 40, 30], 3)).toBe(30);
    expect(expectedValueAtPick([50, 40, 30], 9)).toBe(30);
    expect(expectedValueAtPick([], 1)).toBe(0);
  });

  describe("gradeRookieDraft", () => {
    // Pool: rbStar 60, wrStar 55, teMid 30, wrLate 20.
    const players = new Map(
      [
        gp("rbStar", "RB", 60, 1),
        gp("wrStar", "WR", 55, 2),
        gp("teMid", "TE", 30, 3),
        gp("wrLate", "WR", 20, 4),
      ].map((p) => [p.playerId, p] as const),
    );
    const vets: StrengthPlayer[] = [
      { playerId: "rb1", position: "RB", value: 70, age: 24 },
      { playerId: "rb2", position: "RB", value: 10, age: 24 },
      { playerId: "wr1", position: "WR", value: 50, age: 24 },
      { playerId: "wr2", position: "WR", value: 45, age: 24 },
    ];
    const strengthPlayers = new Map<string, StrengthPlayer>(
      [
        ...vets,
        ...[...players.values()].map((p) => ({
          playerId: p.playerId,
          position: p.position,
          value: p.value,
          age: 21,
        })),
      ].map((p) => [p.playerId, p] as const),
    );
    const teams = [
      { key: "r1", name: "Needs RB", isUser: true },
      { key: "r2", name: "Stacked RB", isUser: false },
    ];
    // Team 1 weak at RB (rb2) and drafts the RB; team 2 strong at RB drafts WR.
    const rosters = [
      // Sleeper roster after completion already holds the rookie — must be stripped.
      { rosterId: 1, playerIds: ["rb2", "wr2", "rbStar"] },
      { rosterId: 2, playerIds: ["rb1", "wr1"] },
    ];
    const picks = [
      { teamKey: "r1", playerId: "rbStar", pickNo: 1, round: 1 },
      { teamKey: "r2", playerId: "wrStar", pickNo: 2, round: 1 },
    ];

    it("rewards filling a need and reports before/after ranks", () => {
      const grades = gradeRookieDraft({
        teams,
        picks,
        players,
        teamsCount: 2,
        rosters,
        strengthPlayers,
        rosterPositions: ["RB", "WR"],
        applyAgeDiscount: true,
      });
      const needsRb = grades.find((g) => g.teamKey === "r1")!;
      const rb = needsRb.positionRanks.find((r) => r.position === "RB")!;
      expect(rb.before).toBe(2);
      expect(rb.after).toBe(1);
      expect(rb.wasNeed).toBeTrue();
      expect(grades[0].teamKey).toBe("r1");
      expect(needsRb.summary).toContain("Improved RB");
    });

    it("falls back to value for slot without league rosters", () => {
      const grades = gradeRookieDraft({
        teams,
        picks: [
          { teamKey: "r1", playerId: "wrLate", pickNo: 1, round: 1 }, // reach: 20 vs 60
          { teamKey: "r2", playerId: "rbStar", pickNo: 2, round: 1 }, // steal: 60 vs 55
        ],
        players,
        teamsCount: 2,
        rosters: [],
        strengthPlayers,
        rosterPositions: [],
        applyAgeDiscount: true,
      });
      expect(grades[0].teamKey).toBe("r2");
      expect(grades.every((g) => g.positionRanks.length === 0 && g.needFit === 0)).toBeTrue();
      expect(grades[0].slotSurplus).toBeCloseTo(5);
      expect(grades[1].slotSurplus).toBeCloseTo(-40);
    });
  });

  it("buildRookieSummary falls back when nothing stands out", () => {
    expect(buildRookieSummary([], null)).toBe("Drafted to consensus");
  });
});
