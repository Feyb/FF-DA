import {
  StartSitCandidate,
  buildStartSitPlan,
  isInactiveInjuryStatus,
  scoreCandidate,
  scoreProjectedStats,
  slotEligibility,
  starterSlots,
} from "./start-sit.util";

const player = (
  playerId: string,
  position: string,
  rawScore: number | null,
  extra: Partial<StartSitCandidate> = {},
): StartSitCandidate => ({
  playerId,
  fullName: `P${playerId}`,
  position,
  team: "KC",
  injuryStatus: null,
  onBye: false,
  rawScore,
  ...extra,
});

describe("start-sit.util", () => {
  describe("scoreProjectedStats", () => {
    it("scores half-PPR with 6-pt pass TD from components", () => {
      // 250*0.04 + 2*6 - 1*2 + 20*0.1 = 10 + 12 - 2 + 2 = 22
      expect(scoreProjectedStats({ pass_yd: 250, pass_td: 2, pass_int: 1, rush_yd: 20 })).toBe(22);
      // 6 rec * 0.5 + 80 * 0.1 + 1 * 6 = 3 + 8 + 6 = 17
      expect(scoreProjectedStats({ rec: 6, rec_yd: 80, rec_td: 1, pts_half_ppr: 99 })).toBe(17);
    });

    it("falls back to pts_half_ppr when no component stats exist", () => {
      expect(scoreProjectedStats({ pts_half_ppr: 12.345, gp: 1 })).toBe(12.35);
    });

    it("returns null for missing/empty stats and ignores non-numeric values", () => {
      expect(scoreProjectedStats(null)).toBeNull();
      expect(scoreProjectedStats(undefined)).toBeNull();
      expect(scoreProjectedStats({ pass_yd: "250" })).toBeNull();
    });

    it("accepts custom weights", () => {
      expect(scoreProjectedStats({ pass_td: 2 }, { pass_td: 4 })).toBe(8);
    });
  });

  describe("injury / bye handling", () => {
    it("treats Out/IR/PUP/Doubtful/Sus as inactive (case-insensitive)", () => {
      for (const s of ["Out", "IR", "PUP", "doubtful", "Sus"]) {
        expect(isInactiveInjuryStatus(s)).withContext(s).toBeTrue();
      }
      expect(isInactiveInjuryStatus("Questionable")).toBeFalse();
      expect(isInactiveInjuryStatus(null)).toBeFalse();
    });

    it("zeroes bye and inactive players and treats missing data as 0", () => {
      expect(scoreCandidate(player("1", "RB", 15, { onBye: true }))).toEqual(
        jasmine.objectContaining({ score: 0, zeroReason: "bye" }),
      );
      expect(scoreCandidate(player("1", "RB", 15, { injuryStatus: "Out" }))).toEqual(
        jasmine.objectContaining({ score: 0, zeroReason: "injury" }),
      );
      expect(scoreCandidate(player("1", "RB", null))).toEqual(
        jasmine.objectContaining({ score: 0, zeroReason: null }),
      );
    });
  });

  describe("slots", () => {
    it("maps flex slots and skips K/DEF/IDP", () => {
      expect(slotEligibility("FLEX")).toEqual(["RB", "WR", "TE"]);
      expect(slotEligibility("SUPER_FLEX")).toEqual(["QB", "RB", "WR", "TE"]);
      expect(slotEligibility("K")).toBeNull();
      expect(slotEligibility("IDP_FLEX")).toBeNull();
    });

    it("drops bench/IR/taxi from roster positions", () => {
      expect(starterSlots(["QB", "RB", "BN", "BN", "IR"])).toEqual(["QB", "RB"]);
    });
  });

  describe("buildStartSitPlan", () => {
    const positions = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "SUPER_FLEX", "K", "BN", "BN"];

    it("finds the optimal lineup, swaps, and totals", () => {
      const candidates = [
        player("qb1", "QB", 20),
        player("qb2", "QB", 18),
        player("rb1", "RB", 15),
        player("rb2", "RB", 5),
        player("rb3", "RB", 12),
        player("wr1", "WR", 14),
        player("wr2", "WR", 9),
        player("te1", "TE", 7),
        player("k1", "K", 8),
      ];
      // Current: rb2 in an RB slot, rb3 in FLEX — same players as optimal, different slots.
      const starters = ["qb1", "rb1", "rb2", "wr1", "wr2", "te1", "rb3", "qb2", "k1"];
      const plan = buildStartSitPlan(positions, starters, candidates);
      expect(plan.optimal.map((a) => a.player?.playerId)).toEqual([
        "qb1",
        "rb1",
        "rb3",
        "wr1",
        "wr2",
        "te1",
        "rb2",
        "qb2",
        "k1",
      ]);
      // Same players, reshuffled → no swaps and equal totals (K excluded from totals)
      expect(plan.swaps).toEqual([]);
      expect(plan.currentTotal).toBe(plan.optimalTotal);
      expect(plan.currentTotal).toBe(20 + 15 + 5 + 14 + 9 + 7 + 12 + 18);
    });

    it("suggests starting a bench player over a weaker starter", () => {
      const candidates = [
        player("qb1", "QB", 20),
        player("qb2", "QB", 18),
        player("rb1", "RB", 15),
        player("rb2", "RB", 5),
        player("rb3", "RB", 12),
        player("rb4", "RB", 8.4),
        player("wr1", "WR", 14),
        player("wr2", "WR", 9),
        player("te1", "TE", 7),
      ];
      // rb4 in SUPER_FLEX, qb2 on the bench, K slot empty ("0").
      const starters = ["qb1", "rb1", "rb2", "wr1", "wr2", "te1", "rb3", "rb4", "0"];
      const plan = buildStartSitPlan(positions, starters, candidates);
      expect(plan.swaps.length).toBe(1);
      expect(plan.swaps[0].start.playerId).toBe("qb2");
      expect(plan.swaps[0].sit?.playerId).toBe("rb2");
      expect(plan.swaps[0].gain).toBe(13);
      expect(plan.gain).toBe(13);
      expect(plan.optimal[8].player).toBeNull(); // K slot stays empty, not optimized
    });

    it("benches a bye/injured starter and flags it", () => {
      const pos = ["QB", "RB", "BN"];
      const candidates = [
        player("qb1", "QB", 20, { onBye: true }),
        player("qb2", "QB", 10),
        player("rb1", "RB", 15, { injuryStatus: "Doubtful" }),
        player("rb2", "RB", 3),
      ];
      const plan = buildStartSitPlan(pos, ["qb1", "rb1"], candidates);
      expect(plan.optimal.map((a) => a.player?.playerId)).toEqual(["qb2", "rb2"]);
      expect(plan.flaggedStarters.map((p) => p.zeroReason)).toEqual(["bye", "injury"]);
      expect(plan.currentTotal).toBe(0);
      expect(plan.optimalTotal).toBe(13);
      expect(plan.swaps.map((s) => `${s.start.playerId}>${s.sit?.playerId}:${s.gain}`)).toEqual([
        "qb2>qb1:10",
        "rb2>rb1:3",
      ]);
    });

    it("solves overlapping flex slots exactly (greedy trap)", () => {
      const pos = ["WRRB_FLEX", "REC_FLEX"];
      const candidates = [player("wr", "WR", 10), player("rb", "RB", 9), player("te", "TE", 1)];
      const plan = buildStartSitPlan(pos, [], candidates);
      expect(plan.optimal.map((a) => a.player?.playerId)).toEqual(["rb", "wr"]);
      expect(plan.optimalTotal).toBe(19);
    });

    it("fills empty starter slots and prefers current starters on ties", () => {
      const pos = ["RB", "FLEX"];
      const candidates = [player("a", "RB", 10), player("b", "WR", 6), player("c", "WR", 6)];
      const plan = buildStartSitPlan(pos, ["a", "0"], candidates);
      expect(plan.swaps.length).toBe(1);
      expect(plan.swaps[0].sit).toBeNull();
      expect(plan.swaps[0].gain).toBe(6);

      const tie = buildStartSitPlan(pos, ["a", "c"], candidates);
      expect(tie.optimal[1].player?.playerId).toBe("c");
      expect(tie.swaps).toEqual([]);
    });

    it("tolerates starters not in the candidate list", () => {
      const plan = buildStartSitPlan(["QB"], ["ghost"], [player("qb", "QB", 5)]);
      expect(plan.current[0].player).toBeNull();
      expect(plan.optimal[0].player?.playerId).toBe("qb");
    });
  });
});
