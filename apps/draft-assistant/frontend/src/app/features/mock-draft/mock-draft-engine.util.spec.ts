/// <reference types="jasmine" />

import type { DraftPlayerRow } from "../../core/models";
import {
  adpProximityWeight,
  buildMarketPool,
  chooseCpuPick,
  countPositions,
  cpuNeedFactor,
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
  unfilledStarterSlots,
} from "./mock-draft-engine.util";
import { createRng } from "../../core/utils/random.util";
import { buildMockPool, buildMockRow, earlyQbDraft } from "./mock-draft.testing";
import { managerHabits, type ManagerHabits } from "../draft/utils/draft-habits.util";
import { roundForPick } from "../draft/utils/pick-order.util";
import { countSlots } from "../draft/utils/starter-needs.util";

const ranked = (rows: DraftPlayerRow[]) => rows.map((r, i) => ({ ...r, marketRank: i + 1 }));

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

  describe("roster template and needs", () => {
    it("uses default templates and the league's when format matches", () => {
      expect(starterTemplate("1qb")).not.toContain("SUPER_FLEX");
      expect(starterTemplate("sf")).toContain("SUPER_FLEX");
      expect(starterTemplate("1qb", ["QB", "RB", "BN"])).toEqual(["QB", "RB"]);
      expect(starterTemplate("sf", ["QB", "RB", "BN"])).toContain("SUPER_FLEX");
    });

    it("counts slots, positions and unfilled starters", () => {
      const slots = countSlots(starterTemplate("1qb"));
      expect(slots["WR"]).toBe(3);
      const counts = countPositions(["QB", "WR", "X"]);
      expect(counts).toEqual({ QB: 1, RB: 0, WR: 1, TE: 0 });
      expect(unfilledStarterSlots(counts, slots)).toBe(5);
    });

    it("boosts empty starters and suppresses a second QB in 1QB", () => {
      const slots = countSlots(starterTemplate("1qb"));
      const empty = countPositions([]);
      const oneQb = countPositions(["QB"]);
      expect(cpuNeedFactor("RB", empty, slots, "1qb", 15)).toBeGreaterThan(1);
      expect(cpuNeedFactor("QB", oneQb, slots, "1qb", 15)).toBeLessThan(0.2);
      expect(cpuNeedFactor("QB", oneQb, countSlots(starterTemplate("sf")), "sf", 15)).toBe(1.25);
    });

    it("forces starters when remaining picks equal unfilled slots", () => {
      const slots = countSlots(["QB", "RB"]);
      const counts = countPositions(["RB"]);
      expect(cpuNeedFactor("RB", counts, slots, "1qb", 1)).toBeLessThan(0.05);
      expect(cpuNeedFactor("QB", counts, slots, "1qb", 1)).toBeGreaterThan(1);
    });
  });

  describe("chooseCpuPick", () => {
    it("weights by ADP proximity", () => {
      expect(adpProximityWeight(3, 5, 2)).toBe(1);
      expect(adpProximityWeight(5, 5, 2)).toBe(1);
      expect(adpProximityWeight(9, 5, 2)).toBeLessThan(adpProximityWeight(7, 5, 2));
    });

    it("is deterministic with a seeded rng and picks near ADP", () => {
      const pool = ranked(buildMarketPool(buildMockPool(40), "startup"));
      const ctx = {
        pickNo: 1,
        counts: countPositions([]),
        slots: countSlots(starterTemplate("1qb")),
        format: "1qb" as const,
        picksLeftIncludingThis: 15,
      };
      const a = chooseCpuPick(pool, ctx, createRng(mixSeed(9, 1)));
      const b = chooseCpuPick(pool, ctx, createRng(mixSeed(9, 1)));
      expect(a).toBe(b);
      const picked = pool.findIndex((r) => r.playerId === a);
      expect(picked).toBeLessThan(5);
    });

    it("avoids a second QB in 1QB", () => {
      const qbs = [1, 2, 3].map((i) =>
        buildMockRow({ playerId: `qb${i}`, position: "QB", adpMean: i }),
      );
      const wr = buildMockRow({ playerId: "wr", position: "WR", adpMean: 4 });
      const ctx = {
        pickNo: 4,
        counts: countPositions(["QB"]),
        slots: countSlots(starterTemplate("1qb")),
        format: "1qb" as const,
        picksLeftIncludingThis: 12,
      };
      let wrCount = 0;
      for (let s = 0; s < 50; s++) {
        if (chooseCpuPick(ranked([...qbs, wr]), ctx, createRng(s)) === "wr") wrCount++;
      }
      expect(wrCount).toBeGreaterThan(30);
    });

    describe("with the habits of a league mate", () => {
      const pool = ranked(buildMarketPool(buildMockPool(60), "startup"));
      const qb = pool.find((r) => r.position === "QB")!;
      /** In each of 5 drafts he takes the same quarterback in round 1, and nobody else does. */
      const takesQbEarly = managerHabits(
        "mate",
        Array.from({ length: 5 }, (_, n) => earlyQbDraft(`d${n}`, "mate", qb.playerId)),
        { mode: "startup", superflex: false, ownLeagueIds: [], now: Date.UTC(2027, 0, 1) },
      );
      const quarterbacks = (habits: ManagerHabits | null, have: string[] = []): number => {
        const ctx = {
          pickNo: 3,
          counts: countPositions(have),
          slots: countSlots(starterTemplate("1qb")),
          format: "1qb" as const,
          picksLeftIncludingThis: 15,
          leagueMate: habits && { habits, round: 1 },
        };
        const seeds = Array.from({ length: 200 }, (_, seed) => seed);
        return seeds.filter((seed) => {
          const id = chooseCpuPick(pool, ctx, createRng(mixSeed(seed, 3)));
          return pool.find((r) => r.playerId === id)!.position === "QB";
        }).length;
      };

      it("REQ-LM-02: takes a quarterback early more often than without them", () => {
        expect(quarterbacks(takesQbEarly)).toBeGreaterThan(2 * quarterbacks(null));
      });

      it("REQ-LM-02: the limit for habits in the odds does not hold for him", () => {
        const sameRank = pool.slice(0, 2).map((r) => ({ ...r, position: "WR", marketRank: 1 }));
        const habits: ManagerHabits = {
          draftCount: 1,
          timesTaken: new Map(),
          players: new Map([[sameRank[1].playerId, Math.log(20)]]),
          positions: [new Map(), new Map(), new Map(), new Map()],
        };
        const ctx = {
          pickNo: 1,
          counts: countPositions([]),
          slots: countSlots(starterTemplate("1qb")),
          format: "1qb" as const,
          picksLeftIncludingThis: 15,
          leagueMate: { habits, round: 1 },
        };
        const taken = Array.from({ length: 200 }, (_, seed) =>
          chooseCpuPick(sameRank, ctx, createRng(mixSeed(seed, 1))),
        ).filter((id) => id === sameRank[1].playerId);
        // A factor of 20 gives 184 of 200. The limit of 1.5 would give 93.
        expect(taken.length).toBeGreaterThan(160);
      });

      it("REQ-LM-03: still avoids a second quarterback in 1QB", () => {
        expect(quarterbacks(takesQbEarly, ["QB"])).toBeLessThan(quarterbacks(takesQbEarly) / 2);
      });

      it("REQ-LM-03: still takes a player who fell far past his market rank", () => {
        const fallen = [{ ...qb, marketRank: 1 }];
        const others = pool.filter((r) => r.position !== "QB" && r.marketRank > 20);
        const ctx = {
          pickNo: 20,
          counts: countPositions([]),
          slots: countSlots(starterTemplate("1qb")),
          format: "1qb" as const,
          picksLeftIncludingThis: 14,
          leagueMate: { habits: takesQbEarly!, round: 2 },
        };
        const seeds = Array.from({ length: 100 }, (_, seed) => seed);
        const taken = seeds.filter(
          (seed) =>
            chooseCpuPick([...fallen, ...others], ctx, createRng(mixSeed(seed, 20))) ===
            fallen[0].playerId,
        );
        expect(taken.length).toBeGreaterThan(50);
      });
    });

    it("returns null when no players remain", () => {
      expect(
        chooseCpuPick(
          [],
          {
            pickNo: 1,
            counts: countPositions([]),
            slots: {},
            format: "1qb",
            picksLeftIncludingThis: 1,
          },
          createRng(1),
        ),
      ).toBeNull();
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
