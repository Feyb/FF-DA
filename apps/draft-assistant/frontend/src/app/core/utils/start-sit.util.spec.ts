import { slotEligibility } from "./lineup-solver.util";
import {
  StartSitCandidate,
  buildStartSitPlan,
  isUnavailableInjuryStatus,
  scoreCandidate,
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
  describe("injury / bye handling", () => {
    it("treats Out/IR/PUP/Doubtful/Sus/NA/COV as unavailable (case-insensitive)", () => {
      for (const s of ["Out", "O", "IR", "PUP", "doubtful", "D", "Sus", "NA", "COV"]) {
        expect(isUnavailableInjuryStatus(s)).withContext(s).toBeTrue();
      }
      expect(isUnavailableInjuryStatus("Questionable")).toBeFalse();
      expect(isUnavailableInjuryStatus(null)).toBeFalse();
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
      // Current: rb2 in an RB slot, rb3 in FLEX — same players as optimal.
      const starters = ["qb1", "rb1", "rb2", "wr1", "wr2", "te1", "rb3", "qb2", "k1"];
      const plan = buildStartSitPlan(positions, starters, candidates);
      // Same players → the order stays as it is (REQ-SS-08); K excluded from totals
      expect(plan.optimal.map((a) => a.player?.playerId)).toEqual(starters);
      expect(plan.orderChanges).toEqual([]);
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

    it("only touches the slots a swap needs", () => {
      const pos = ["RB", "RB", "WR", "FLEX"];
      const candidates = [
        player("rb1", "RB", 8),
        player("rb2", "RB", 15),
        player("wr1", "WR", 10),
        player("wr2", "WR", 12),
        player("wr3", "WR", 3),
      ];
      const plan = buildStartSitPlan(pos, ["rb1", "rb2", "wr3", "wr1"], candidates);
      expect(plan.optimal.map((a) => a.player?.playerId)).toEqual(["rb1", "rb2", "wr2", "wr1"]);
    });

    it("moves a starter only when the newcomer fits nowhere else", () => {
      const pos = ["RB", "WR", "FLEX"];
      const candidates = [
        player("rb1", "RB", 15),
        player("wr1", "WR", 3),
        player("wr2", "WR", 10),
        player("rb2", "RB", 9),
      ];
      const plan = buildStartSitPlan(pos, ["rb1", "wr1", "wr2"], candidates);
      expect(plan.optimal.map((a) => a.player?.playerId)).toEqual(["rb1", "wr2", "rb2"]);
    });

    it("leaves an empty slot empty when only a bye player could fill it", () => {
      const plan = buildStartSitPlan(
        ["RB", "FLEX"],
        ["a", "0"],
        [player("a", "RB", 10), player("b", "WR", 9, { onBye: true })],
      );
      expect(plan.optimal[1].player).toBeNull();
    });

    it("tolerates starters not in the candidate list", () => {
      const plan = buildStartSitPlan(["QB"], ["ghost"], [player("qb", "QB", 5)]);
      expect(plan.current[0].player).toBeNull();
      expect(plan.optimal[0].player?.playerId).toBe("qb");
    });
  });

  describe("kickoff order (REQ-SS-08)", () => {
    const NOW = Date.UTC(2026, 11, 31, 12);
    const THU = Date.UTC(2027, 0, 1, 1, 15);
    const SUN_EARLY = Date.UTC(2027, 0, 3, 18);
    const SUN_LATE = Date.UTC(2027, 0, 3, 21, 5);
    const SUN_LATER = Date.UTC(2027, 0, 3, 21, 25);
    const MON = Date.UTC(2027, 0, 5, 1, 15);
    const pos = ["RB", "WR", "FLEX"];
    const starters = ["rb1", "wrLate", "wrEarly"];
    const roster = (
      late: number | null,
      early: number | null,
      bench: StartSitCandidate[],
    ): StartSitCandidate[] => [
      player("rb1", "RB", 15, { kickoff: SUN_EARLY }),
      player("wrLate", "WR", 14, { kickoff: late }),
      player("wrEarly", "WR", 12, { kickoff: early }),
      ...bench,
    ];
    const rbBench = player("rbBench", "RB", 8, { kickoff: MON });
    const ids = (plan: ReturnType<typeof buildStartSitPlan>) =>
      plan.optimal.map((a) => a.player?.playerId);

    it("moves the later kickoff to FLEX when another position could then replace it", () => {
      const plan = buildStartSitPlan(pos, starters, roster(MON, SUN_EARLY, [rbBench]), {
        now: NOW,
      });
      expect(ids(plan)).toEqual(["rb1", "wrEarly", "wrLate"]);
      expect(plan.gain).toBe(0);
      expect(plan.swaps).toEqual([]);
      expect(plan.orderChanges.length).toBe(1);
      const [change] = plan.orderChanges;
      expect(change.later.playerId).toBe("wrLate");
      expect(change.laterSlot).toBe("FLEX");
      expect(change.earlierSlot).toBe("WR");
      expect(change.replacement.playerId).toBe("rbBench");
      expect(change.benefit).toBe(8);
    });

    const unchanged = (candidates: StartSitCandidate[], options = {}) => {
      const plan = buildStartSitPlan(pos, starters, candidates, { now: NOW, ...options });
      expect(ids(plan)).toEqual(starters);
      expect(plan.orderChanges).toEqual([]);
    };

    it("keeps the order when the later kickoff is already in FLEX", () => {
      unchanged(roster(SUN_EARLY, MON, [rbBench]));
    });

    it("keeps the order when a same-position bench player is about as good", () => {
      unchanged(roster(MON, SUN_EARLY, [rbBench, player("wrB", "WR", 7, { kickoff: MON })]));
    });

    it("keeps the order when the replacement has already played or nobody is left", () => {
      unchanged(roster(MON, SUN_EARLY, [player("rbB", "RB", 8, { kickoff: SUN_EARLY })]));
      unchanged(roster(MON, SUN_EARLY, []));
    });

    it("keeps the order when inactives are out before the earlier game starts", () => {
      unchanged(roster(SUN_LATER, SUN_LATE, [rbBench]));
    });

    it("never moves a player whose game has started", () => {
      unchanged(roster(MON, THU, [rbBench]), { now: THU });
    });

    it("keeps the order without kickoff times or projected points", () => {
      unchanged(roster(null, null, [rbBench]));
      unchanged(roster(MON, SUN_EARLY, [rbBench]), { proposeOrder: false });
    });
  });
});
