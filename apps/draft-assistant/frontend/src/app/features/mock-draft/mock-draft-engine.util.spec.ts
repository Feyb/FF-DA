/// <reference types="jasmine" />

import {
  buildMarketPool,
  defaultRookieClass,
  defaultSettingsFromLeague,
  isSnakeMode,
  marketKey,
  mixSeed,
  MockPick,
  nextPickForSlot,
  normalizeSettings,
  slotForPick,
  starterTemplate,
  undoLastUserPick,
} from "./mock-draft-engine.util";
import { createRng } from "../../core/utils/random.util";
import { buildMockPool, buildMockRow } from "./mock-draft.testing";
import { roundForPick } from "../draft/utils/pick-order.util";

describe("mock-draft-engine.util", () => {
  describe("createRng / mixSeed", () => {
    it("is deterministic for the same seed and in [0,1)", () => {
      const a = createRng(42);
      const b = createRng(42);
      for (let i = 0; i < 50; i++) {
        const v = a();
        expect(v).toBe(b());
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThan(1);
      }
    });

    it("differs across seeds and pick numbers", () => {
      expect(createRng(1)()).not.toBe(createRng(2)());
      expect(mixSeed(7, 1)).not.toBe(mixSeed(7, 2));
      expect(mixSeed(7, 3)).toBe(mixSeed(7, 3));
    });
  });

  describe("settings", () => {
    const defaults = defaultSettingsFromLeague(null);

    it("defaults to 12 teams / 15 rounds / 1QB without a league", () => {
      expect(defaults).toEqual({
        teams: 12,
        userSlot: null,
        rounds: 15,
        format: "1qb",
        mode: "startup",
        speed: "fast",
        likeLeagueMates: true,
        rookieClass: defaultRookieClass(),
        includeProspects: false,
      });
    });

    it("derives teams, rounds and superflex from the league", () => {
      const s = defaultSettingsFromLeague({
        total_rosters: 10,
        roster_positions: ["QB", "RB", "WR", "SUPER_FLEX", "BN", "BN"],
      });
      expect(s.teams).toBe(10);
      expect(s.rounds).toBe(6);
      expect(s.format).toBe("sf");
    });

    it("clamps league teams into 4–16", () => {
      expect(defaultSettingsFromLeague({ total_rosters: 20 }).teams).toBe(16);
      expect(defaultSettingsFromLeague({ total_rosters: 2 }).teams).toBe(4);
    });

    it("normalizes invalid persisted values", () => {
      const s = normalizeSettings(
        {
          teams: 99,
          userSlot: 50,
          rounds: -3,
          format: "x" as never,
          mode: "bad" as never,
          speed: "warp" as never,
        },
        defaults,
      );
      expect(s.teams).toBe(16);
      expect(s.userSlot).toBe(16);
      expect(s.rounds).toBe(1);
      expect(s.format).toBe("1qb");
      expect(s.mode).toBe("startup");
      expect(s.speed).toBe("fast");
    });

    it("REQ-LM-01: keeps the switch off once it was turned off", () => {
      expect(normalizeSettings({ likeLeagueMates: false }, defaults).likeLeagueMates).toBeFalse();
      expect(normalizeSettings({ teams: 10 }, defaults).likeLeagueMates).toBeTrue();
    });

    it("keeps an explicit random slot and falls back to defaults for null input", () => {
      expect(normalizeSettings({ userSlot: null }, { ...defaults, userSlot: 3 }).userSlot).toBe(
        null,
      );
      expect(normalizeSettings(null, defaults)).toEqual(defaults);
    });
  });

  describe("draft order", () => {
    it("is snake except in rookie mode", () => {
      expect(isSnakeMode("startup")).toBeTrue();
      expect(isSnakeMode("redraft")).toBeTrue();
      expect(isSnakeMode("rookie")).toBeFalse();
    });

    it("maps pick numbers to slots for snake and linear", () => {
      expect([1, 4, 5, 8, 9].map((n) => slotForPick(n, 4, true))).toEqual([1, 4, 4, 1, 1]);
      expect([1, 4, 5, 8].map((n) => slotForPick(n, 4, false))).toEqual([1, 4, 1, 4]);
      expect(roundForPick(5, 4)).toBe(2);
    });

    it("finds a slot's next pick or null at the end", () => {
      expect(nextPickForSlot(2, 1, 4, true, 12)).toBe(8);
      expect(nextPickForSlot(2, 1, 4, false, 12)).toBe(5);
      expect(nextPickForSlot(10, 1, 4, true, 12)).toBeNull();
    });
  });

  describe("market pool", () => {
    it("uses mode-specific market keys", () => {
      const r = buildMockRow({ adpMean: 30, fpAdpRank: 20, ktcRank: 10, flockRookieRank: 2 });
      expect(marketKey(r, "redraft")).toBe(30);
      expect(marketKey(r, "startup")).toBe(20);
      expect(marketKey(r, "rookie")).toBe(2);
      // Both rookie lists count rookies only; the KTC rank counts all players.
      const noFlock = buildMockRow({ fpAdpRank: 3, ktcRank: 60, flockRookieRank: null });
      expect(marketKey(noFlock, "rookie")).toBe(3);
      const none = buildMockRow({
        adpMean: null,
        fpAdpRank: null,
        ktcRank: null,
        averageRank: null,
      });
      expect(marketKey(none, "startup")).toBeNull();
      // Redraft: dynasty rankings never decide; without ADP the redraft value rank does.
      const noAdp = buildMockRow({ adpMean: null, fpAdpRank: 1, ktcRank: 1, averageRank: 1 });
      expect(marketKey(noAdp, "redraft")).toBeNull();
      expect(marketKey(noAdp, "redraft", 7)).toBe(7);
    });

    it("orders the pool by market key and keeps the rows as they are", () => {
      const rows = [
        buildMockRow({ playerId: "b", fpAdpRank: 5 }),
        buildMockRow({ playerId: "a", fpAdpRank: 2 }),
        buildMockRow({ playerId: "x", fpAdpRank: null, ktcRank: null, averageRank: null }),
      ];
      const pool = buildMarketPool(rows, "startup");
      expect(pool).toEqual([rows[1], rows[0]]);
    });

    it("REQ-MD-06: follows Sleeper ADP first, and puts players without one behind it", () => {
      const rows = [
        buildMockRow({ playerId: "late", fpAdpRank: 1, adpMean: 1, sleeperAdp: 30 }),
        buildMockRow({ playerId: "missing", fpAdpRank: 2, adpMean: 2 }),
        buildMockRow({ playerId: "early", fpAdpRank: 50, adpMean: 50, sleeperAdp: 4 }),
      ];
      for (const mode of ["startup", "redraft"] as const) {
        const pool = buildMarketPool(rows, mode);
        expect(pool.map((r) => r.playerId)).toEqual(["early", "late", "missing"]);
      }
    });

    it("keeps only rookies in rookie mode", () => {
      const pool = buildMarketPool(buildMockPool(30), "rookie");
      expect(pool.every((r) => r.rookie)).toBeTrue();
      expect(pool.length).toBe(10);
    });
  });

  describe("roster template", () => {
    it("uses default templates and the league's when format matches", () => {
      expect(starterTemplate("1qb")).not.toContain("SUPER_FLEX");
      expect(starterTemplate("sf")).toContain("SUPER_FLEX");
      expect(starterTemplate("1qb", ["QB", "RB", "BN"])).toEqual(["QB", "RB"]);
      expect(starterTemplate("sf", ["QB", "RB", "BN"])).toContain("SUPER_FLEX");
    });
  });

  describe("undoLastUserPick", () => {
    const pick = (pickNo: number, isUser: boolean): MockPick => ({
      pickNo,
      round: 1,
      slot: 1,
      playerId: `p${pickNo}`,
      isUser,
    });

    it("drops the last user pick and everything after it", () => {
      const picks = [pick(1, false), pick(2, true), pick(3, false), pick(4, true), pick(5, false)];
      expect(undoLastUserPick(picks).map((p) => p.pickNo)).toEqual([1, 2, 3]);
    });

    it("is a no-op without user picks", () => {
      expect(undoLastUserPick([pick(1, false)]).length).toBe(1);
    });
  });
});
