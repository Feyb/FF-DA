/// <reference types="jasmine" />

import { __test__, naturalTiers, TierInput } from "./natural-tiers.util";

describe("tier-cliff.util", () => {
  describe("jenksBreaks", () => {
    it("splits a clearly bimodal distribution near the gap", () => {
      const values = [1, 2, 3, 4, 50, 51, 52, 53];
      const breaks = __test__.jenksBreaks(values, 2);
      expect(breaks.length).toBe(1);
      // The break should fall between index 3 (value 4) and 4 (value 50).
      expect(breaks[0]).toBe(4);
    });

    it("returns empty array if numClasses is 1 or N <= numClasses", () => {
      expect(__test__.jenksBreaks([1, 2, 3], 1)).toEqual([]);
      expect(__test__.jenksBreaks([1, 2], 3)).toEqual([]);
    });
  });

  describe("naturalTiers", () => {
    function buildPool(values: number[], pos = "WR"): TierInput[] {
      return values.map((v, i) => ({
        playerId: `${pos}${i}`,
        position: pos,
        value: v,
      }));
    }

    it("assigns tier 1 to the highest-value cluster", () => {
      const players = buildPool([90, 88, 85, 60, 58, 56, 30, 28, 26, 5, 3, 1, 50, 70, 35]);
      const tierByPlayer = naturalTiers(players);
      const tierForBest = tierByPlayer.get("WR0");
      const tierForWorst = tierByPlayer.get("WR11");
      expect(tierForBest).toBeDefined();
      expect(tierForWorst).toBeDefined();
      if (tierForBest !== undefined && tierForWorst !== undefined) {
        expect(tierForBest).toBeLessThan(tierForWorst);
      }
    });

    it("isolates positions from each other", () => {
      const players: TierInput[] = [
        ...buildPool([90, 80, 50, 40], "WR"),
        ...buildPool([95, 30], "QB"),
      ];
      const tierByPlayer = naturalTiers(players);
      const wrTiers = new Set(["WR0", "WR1", "WR2", "WR3"].map((id) => tierByPlayer.get(id)));
      const qbTiers = new Set(["QB0", "QB1"].map((id) => tierByPlayer.get(id)));
      // Both positions should produce at least 2 distinct tiers despite being independent pools.
      expect(wrTiers.size).toBeGreaterThanOrEqual(2);
      expect(qbTiers.size).toBeGreaterThanOrEqual(2);
    });

    it("assigns tier 1 to the top band and tierCount to the bottom band", () => {
      // Three clearly separated clusters of 3 players each.
      const players = buildPool([90, 89, 88, 50, 49, 48, 10, 9, 8]);
      const tierByPlayer = naturalTiers(players, { tierCount: () => 3 });
      expect(tierByPlayer.get("WR0")).toBe(1);
      expect(tierByPlayer.get("WR3")).toBe(2);
      expect(tierByPlayer.get("WR6")).toBe(3);
      // All assigned tiers must be in [1, tierCount].
      for (const a of tierByPlayer.values()) {
        expect(a).toBeGreaterThanOrEqual(1);
        expect(a).toBeLessThanOrEqual(3);
      }
    });

    it("gives each player its own tier when n <= tierCount (no Jenks breaks)", () => {
      // 3 players, tierCount = 4 → clamped to 3, one tier per player in desc order.
      const players = buildPool([80, 50, 20]);
      const tierByPlayer = naturalTiers(players, { tierCount: () => 4 });
      expect(tierByPlayer.get("WR0")).toBe(1);
      expect(tierByPlayer.get("WR1")).toBe(2);
      expect(tierByPlayer.get("WR2")).toBe(3);
    });

    it("ignores players with null value", () => {
      const players: TierInput[] = [
        { playerId: "a", position: "WR", value: 90 },
        { playerId: "b", position: "WR", value: null },
        { playerId: "c", position: "WR", value: 30 },
      ];
      const tierByPlayer = naturalTiers(players);
      expect(tierByPlayer.has("b")).toBe(false);
    });
  });
});
