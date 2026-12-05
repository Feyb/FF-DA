import { SleeperMatchupEntry } from "../models";
import {
  MatchupPlayerInput,
  MatchupPlayerLine,
  alignStarters,
  edgeSummary,
  findOpponentEntry,
  matchupPhase,
  normalCdf,
  pairSlots,
  positionCv,
  scoreMatchupPlayer,
  sideTotals,
  slotGroup,
  teamStdDev,
  winProbability,
} from "./matchup.util";

const input = (overrides: Partial<MatchupPlayerInput> = {}): MatchupPlayerInput => ({
  playerId: "p1",
  fullName: "Player One",
  position: "WR",
  team: "KC",
  injuryStatus: null,
  onBye: false,
  projection: 10,
  actual: null,
  ...overrides,
});

const line = (
  position: string,
  expected: number,
  remaining = expected,
  id = `${position}-${expected}`,
): MatchupPlayerLine => ({
  playerId: id,
  fullName: id,
  position,
  team: null,
  injuryStatus: null,
  projected: expected,
  actual: null,
  remaining,
  expected,
  zeroReason: null,
});

const entry = (roster_id: number, matchup_id: number | null, points = 0): SleeperMatchupEntry => ({
  roster_id,
  matchup_id,
  points,
});

describe("matchup.util", () => {
  describe("findOpponentEntry", () => {
    const entries = [entry(1, 1), entry(2, 2), entry(3, 1), entry(4, 2), entry(5, null)];

    it("finds the roster sharing the matchup_id", () => {
      const found = findOpponentEntry(entries, 1);
      expect(found?.mine.roster_id).toBe(1);
      expect(found?.theirs.roster_id).toBe(3);
      expect(findOpponentEntry(entries, 4)?.theirs.roster_id).toBe(2);
    });

    it("returns null without matchup_id, without opponent or for unknown rosters", () => {
      expect(findOpponentEntry(entries, 5)).toBeNull();
      expect(findOpponentEntry([entry(1, 7)], 1)).toBeNull();
      expect(findOpponentEntry(entries, 99)).toBeNull();
      expect(findOpponentEntry([], 1)).toBeNull();
    });
  });

  describe("matchupPhase", () => {
    it("classifies past, future and current weeks", () => {
      expect(matchupPhase(3, 5, "regular", [])).toBe("final");
      expect(matchupPhase(7, 5, "regular", [entry(1, 1, 12)])).toBe("pre");
      expect(matchupPhase(5, 5, "regular", [entry(1, 1, 0)])).toBe("pre");
      expect(matchupPhase(5, 5, "regular", [entry(1, 1, 0), entry(2, 1, 8.4)])).toBe("live");
    });

    it("treats every week as final in the post-season", () => {
      expect(matchupPhase(18, 18, "post", [])).toBe("final");
    });
  });

  describe("scoreMatchupPlayer", () => {
    it("pre-game: projection, no actual", () => {
      const l = scoreMatchupPlayer(input({ projection: 12.345 }), "pre");
      expect(l.projected).toBe(12.35);
      expect(l.actual).toBeNull();
      expect(l.remaining).toBe(12.35);
      expect(l.expected).toBe(12.35);
    });

    it("bye and unavailable players project 0", () => {
      expect(scoreMatchupPlayer(input({ onBye: true }), "pre")).toEqual(
        jasmine.objectContaining({ projected: 0, expected: 0, zeroReason: "bye" }),
      );
      expect(scoreMatchupPlayer(input({ injuryStatus: "Out" }), "pre")).toEqual(
        jasmine.objectContaining({ projected: 0, expected: 0, zeroReason: "injury" }),
      );
      expect(scoreMatchupPlayer(input({ injuryStatus: "Questionable" }), "pre").projected).toBe(10);
      expect(scoreMatchupPlayer(input({ projection: null }), "pre").projected).toBe(0);
    });

    it("final: actual only, nothing remaining", () => {
      const l = scoreMatchupPlayer(input({ actual: 21.4 }), "final");
      expect(l.actual).toBe(21.4);
      expect(l.remaining).toBe(0);
      expect(l.expected).toBe(21.4);
      expect(scoreMatchupPlayer(input({ actual: null }), "final").actual).toBe(0);
    });

    it("live: players with points are done, players at 0 still have their projection", () => {
      const played = scoreMatchupPlayer(input({ actual: 7 }), "live");
      expect(played.remaining).toBe(0);
      expect(played.expected).toBe(7);
      const pending = scoreMatchupPlayer(input({ actual: 0 }), "live");
      expect(pending.actual).toBe(0);
      expect(pending.remaining).toBe(10);
      expect(pending.expected).toBe(10);
    });
  });

  describe("alignStarters / pairSlots", () => {
    it("drops bench slots and maps empty slots to null", () => {
      const { slots, ids } = alignStarters(
        ["QB", "RB", "FLEX", "BN", "BN", "IR"],
        ["a", "0", "c", "x"],
      );
      expect(slots).toEqual(["QB", "RB", "FLEX"]);
      expect(ids).toEqual(["a", null, "c"]);
      expect(alignStarters(["QB"], null).ids).toEqual([null]);
    });

    it("pairs slots and marks the edge", () => {
      const rows = pairSlots(
        ["QB", "RB", "WR"],
        [line("QB", 20), line("RB", 10), null],
        [line("QB", 15), line("RB", 10), line("WR", 8)],
      );
      expect(rows.map((r) => r.edge)).toEqual(["mine", "even", "theirs"]);
      expect(rows[0].diff).toBe(5);
      expect(rows[2].diff).toBe(-8);
      expect(rows[2].mine).toBeNull();
    });
  });

  describe("variance and totals", () => {
    it("uses the position CVs with a default", () => {
      expect(positionCv("QB")).toBe(0.35);
      expect(positionCv("TE")).toBe(0.6);
      expect(positionCv("LB")).toBe(0.55);
    });

    it("team SD = sqrt(Σ (cv × remaining)²)", () => {
      // QB 20 → 7, RB 10 → 5  ⇒ sqrt(49 + 25)
      expect(teamStdDev([line("QB", 20), line("RB", 10), null])).toBeCloseTo(Math.sqrt(74), 10);
      expect(teamStdDev([line("WR", 12, 0)])).toBe(0);
      expect(teamStdDev([])).toBe(0);
    });

    it("pre-game totals are projections", () => {
      const t = sideTotals([line("QB", 20), line("RB", 10)], "pre", 0);
      expect(t.actual).toBeNull();
      expect(t.projected).toBe(30);
      expect(t.mean).toBe(30);
    });

    it("live totals = team points + remaining, variance only from remaining", () => {
      const done = { ...line("QB", 25, 0), actual: 25, projected: 20 };
      const pending = { ...line("RB", 10, 10), actual: 0 };
      const t = sideTotals([done, pending], "live", 25.5);
      expect(t.actual).toBe(25.5);
      expect(t.mean).toBe(35.5);
      expect(t.sd).toBeCloseTo(5, 10);
      expect(sideTotals([done, pending], "live", null).actual).toBe(25);
    });
  });

  describe("normalCdf", () => {
    it("matches reference values within 1e-6", () => {
      const cases: [number, number][] = [
        [0, 0.5],
        [1, 0.8413447461],
        [-1, 0.1586552539],
        [1.96, 0.9750021049],
        [-1.96, 0.0249978951],
        [2.5, 0.9937903347],
        [3, 0.998650102],
        [-3, 0.001349898],
        [0.5, 0.6914624613],
      ];
      for (const [x, expected] of cases) {
        expect(Math.abs(normalCdf(x) - expected)).toBeLessThan(1e-6);
      }
    });

    it("is symmetric and handles infinities", () => {
      expect(normalCdf(0.7) + normalCdf(-0.7)).toBeCloseTo(1, 12);
      expect(normalCdf(Infinity)).toBe(1);
      expect(normalCdf(-Infinity)).toBe(0);
      expect(normalCdf(10)).toBeCloseTo(1, 12);
    });
  });

  describe("winProbability", () => {
    it("equal teams → 50 %", () => {
      expect(winProbability(100, 15, 100, 15)).toBe(0.5);
      expect(winProbability(100, 0, 100, 0)).toBe(0.5);
    });

    it("zero variance → certain by the sign of the difference", () => {
      expect(winProbability(101, 0, 100, 0)).toBe(1);
      expect(winProbability(99, 0, 100, 0)).toBe(0);
    });

    it("uses the combined SD", () => {
      // diff 10, sd sqrt(36 + 64) = 10 ⇒ Φ(1)
      expect(winProbability(110, 6, 100, 8)).toBeCloseTo(0.8413447, 6);
      expect(winProbability(100, 8, 110, 6)).toBeCloseTo(0.1586553, 6);
      // one-sided variance still works
      expect(winProbability(110, 10, 100, 0)).toBeCloseTo(0.8413447, 6);
    });
  });

  describe("edge summary", () => {
    it("maps slots to groups", () => {
      expect(slotGroup("QB")).toBe("QB");
      expect(slotGroup("SUPER_FLEX")).toBe("FLEX");
      expect(slotGroup("WRRB_FLEX")).toBe("FLEX");
      expect(slotGroup("REC_FLEX")).toBe("FLEX");
      expect(slotGroup("DEF")).toBe("DEF");
      expect(slotGroup("DL")).toBe("IDP");
    });

    it("sums expected points per group in display order (only present groups)", () => {
      const rows = pairSlots(
        ["WR", "QB", "WR", "FLEX", "SUPER_FLEX"],
        [line("WR", 10), line("QB", 18), line("WR", 6), line("RB", 9), line("QB", 15)],
        [line("WR", 8), line("QB", 22), line("WR", 8), line("TE", 4), null],
      );
      const summary = edgeSummary(rows);
      expect(summary.map((s) => s.group)).toEqual(["QB", "WR", "FLEX"]);
      expect(summary[0]).toEqual({ group: "QB", mine: 18, theirs: 22, diff: -4, edge: "theirs" });
      expect(summary[1]).toEqual({ group: "WR", mine: 16, theirs: 16, diff: 0, edge: "even" });
      expect(summary[2]).toEqual({ group: "FLEX", mine: 24, theirs: 4, diff: 20, edge: "mine" });
      expect(edgeSummary([])).toEqual([]);
    });
  });
});
