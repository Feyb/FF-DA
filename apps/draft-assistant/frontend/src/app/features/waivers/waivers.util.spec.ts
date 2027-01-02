/// <reference types="jasmine" />

import { ConsensusAggregatorService } from "../../core/services/consensus-aggregator.service";
import {
  buildConsensusInputs,
  buildWaiverSuggestions,
  fillLineup,
  filterFreeAgents,
  FreeAgentInput,
  isInjured,
  needBoost,
  netValueGain,
  resolveWaiverBudget,
  rosteredPlayerIds,
  scoreFreeAgent,
  suggestDrop,
  suggestFaabBid,
  trendingBoost,
  ValuedPlayer,
  valueModeForLeague,
  waiverSourceWeights,
  WAIVER_WEIGHTS,
  weakestStarterByPosition,
} from "./waivers.util";

const p = (playerId: string, position: string, value: number): ValuedPlayer => ({
  playerId,
  position,
  value,
});

const fa = (overrides: Partial<FreeAgentInput> = {}): FreeAgentInput => ({
  playerId: "fa1",
  fullName: "Free Agent",
  position: "WR",
  team: "KC",
  age: 24,
  rookie: false,
  injuryStatus: null,
  byeWeek: 10,
  value: 30,
  ...overrides,
});

describe("waivers.util", () => {
  describe("valueModeForLeague", () => {
    it("maps dynasty to dynasty, keeper and everything else to redraft", () => {
      expect(valueModeForLeague({ type: 2 })).toBe("dynasty");
      expect(valueModeForLeague({ type: 1 })).toBe("redraft");
      expect(valueModeForLeague({ type: 0 })).toBe("redraft");
      expect(valueModeForLeague({})).toBe("redraft");
      expect(valueModeForLeague(null)).toBe("redraft");
    });
  });

  describe("fillLineup", () => {
    it("fills restrictive slots first and flex with the best leftover", () => {
      const lineup = fillLineup(
        ["QB", "RB", "WR", "FLEX", "BN", "BN"],
        [
          p("q", "QB", 50),
          p("r1", "RB", 80),
          p("r2", "RB", 40),
          p("w1", "WR", 60),
          p("w2", "WR", 30),
        ],
      );
      expect(lineup.map((s) => [s.slot, s.player?.playerId ?? null])).toEqual([
        ["QB", "q"],
        ["RB", "r1"],
        ["WR", "w1"],
        ["FLEX", "r2"],
      ]);
    });

    it("leaves slots empty when nobody is eligible", () => {
      const lineup = fillLineup(["QB", "TE"], [p("q", "QB", 50)]);
      expect(lineup[1].player).toBeNull();
    });

    it("ignores K/DEF/IDP slots", () => {
      expect(fillLineup(["K", "DEF", "DL"], [p("q", "QB", 50)])).toEqual([]);
    });
  });

  describe("weakestStarterByPosition / needBoost", () => {
    it("takes the min across eligible slots and treats empty as 0", () => {
      const lineup = fillLineup(["QB", "RB", "FLEX", "TE"], [p("q", "QB", 70), p("r", "RB", 60)]);
      const weakest = weakestStarterByPosition(lineup);
      expect(weakest.QB).toBe(70);
      expect(weakest.RB).toBe(0); // FLEX empty
      expect(weakest.TE).toBe(0);
    });

    it("returns null for positions the league cannot start", () => {
      const weakest = weakestStarterByPosition(fillLineup(["RB"], [p("r", "RB", 60)]));
      expect(weakest.QB).toBeNull();
      expect(needBoost(weakest.QB)).toBe(0);
    });

    it("scales need linearly from needMax at 0 to 0 at threshold", () => {
      expect(needBoost(0)).toBe(WAIVER_WEIGHTS.needMax);
      expect(needBoost(WAIVER_WEIGHTS.needThreshold / 2)).toBeCloseTo(WAIVER_WEIGHTS.needMax / 2);
      expect(needBoost(WAIVER_WEIGHTS.needThreshold)).toBe(0);
      expect(needBoost(90)).toBe(0);
    });
  });

  describe("trendingBoost / scoreFreeAgent", () => {
    it("gives max boost to the top-trending player and 0 to non-trending", () => {
      expect(trendingBoost(500, 500)).toBe(WAIVER_WEIGHTS.trendingMax);
      expect(trendingBoost(0, 500)).toBe(0);
      expect(trendingBoost(10, 0)).toBe(0);
      const mid = trendingBoost(50, 500);
      expect(mid).toBeGreaterThan(0);
      expect(mid).toBeLessThan(WAIVER_WEIGHTS.trendingMax);
    });

    it("sums the weighted parts", () => {
      const s = scoreFreeAgent(40, 5, 3);
      expect(s.score).toBe(48);
      expect(s.valuePart).toBe(40);
    });
  });

  describe("suggestDrop", () => {
    const positions = ["QB", "RB", "WR", "FLEX", "BN", "BN", "IR"];

    it("reports an open spot when the active roster is below capacity", () => {
      expect(suggestDrop(positions, [p("q", "QB", 50)])).toEqual({ kind: "open-spot" });
    });

    it("drops the lowest-value bench skill player, never a starter or kicker", () => {
      const roster = [
        p("q", "QB", 50),
        p("r1", "RB", 5), // starter despite low value (only RB)
        p("w1", "WR", 60),
        p("w2", "WR", 40),
        p("w3", "WR", 10),
        p("k", "K", 0),
      ];
      const drop = suggestDrop(positions, roster);
      expect(drop.kind).toBe("drop");
      expect(drop.kind === "drop" && drop.player.playerId).toBe("w3");
    });

    it("returns none when every bench player is needed to fill a slot", () => {
      const drop = suggestDrop(["QB", "RB"], [p("q", "QB", 50), p("k", "K", 0)]);
      expect(drop).toEqual({ kind: "none" });
    });

    it("computes net value gain", () => {
      expect(netValueGain(30, { kind: "drop", player: p("x", "WR", 12) })).toBe(18);
      expect(netValueGain(30, { kind: "open-spot" })).toBe(30);
      expect(netValueGain(30, { kind: "none" })).toBeNull();
    });
  });

  describe("resolveWaiverBudget / suggestFaabBid", () => {
    it("uses FAAB when waiver_type is 2", () => {
      expect(
        resolveWaiverBudget(
          { waiver_type: 2, waiver_budget: 100 },
          { waiver_budget_used: 35, waiver_position: 3 },
        ),
      ).toEqual({ mode: "faab", budget: 100, used: 35, remaining: 65 });
    });

    it("falls back to waiver priority otherwise", () => {
      expect(resolveWaiverBudget({ waiver_type: 0 }, { waiver_position: 4 })).toEqual({
        mode: "priority",
        priority: 4,
      });
      expect(resolveWaiverBudget({}, {})).toEqual({ mode: "priority", priority: null });
    });

    it("bids by tier as a share of remaining budget", () => {
      expect(suggestFaabBid(85, 100)).toEqual(jasmine.objectContaining({ amount: 30 }));
      expect(suggestFaabBid(65, 100).amount).toBe(15);
      expect(suggestFaabBid(45, 100).amount).toBe(5);
      expect(suggestFaabBid(10, 100).amount).toBe(1);
      expect(suggestFaabBid(10, 100).tier.tier).toBe(4);
    });

    it("bids at least $1 while budget remains and never more than remaining", () => {
      expect(suggestFaabBid(10, 3).amount).toBe(1);
      expect(suggestFaabBid(85, 1).amount).toBe(1);
      expect(suggestFaabBid(85, 0).amount).toBe(0);
    });
  });

  describe("free agent helpers", () => {
    it("collects rostered ids from players, reserve and taxi", () => {
      const ids = rosteredPlayerIds([
        { players: ["a", "b"], reserve: ["c"], taxi: ["d"] },
        { players: null, reserve: null },
      ]);
      expect([...ids].sort()).toEqual(["a", "b", "c", "d"]);
    });

    it("detects injury designations", () => {
      expect(isInjured("Questionable")).toBeTrue();
      expect(isInjured("IR")).toBeTrue();
      expect(isInjured(null)).toBeFalse();
      expect(isInjured("Healthy")).toBeFalse();
    });

    it("filters by position, rookies and injury", () => {
      const players = [
        fa({ playerId: "a", position: "WR" }),
        fa({ playerId: "b", position: "RB", rookie: true }),
        fa({ playerId: "c", position: "RB", injuryStatus: "Out" }),
      ];
      const ids = (f: Parameters<typeof filterFreeAgents>[1]) =>
        filterFreeAgents(players, f).map((x) => x.playerId);
      expect(ids({ positions: ["RB"], rookiesOnly: false, hideInjured: false })).toEqual([
        "b",
        "c",
      ]);
      expect(ids({ positions: ["RB", "WR"], rookiesOnly: true, hideInjured: false })).toEqual([
        "b",
      ]);
      expect(ids({ positions: ["RB", "WR"], rookiesOnly: false, hideInjured: true })).toEqual([
        "a",
        "b",
      ]);
    });
  });

  describe("buildConsensusInputs", () => {
    const row = {
      playerId: "x",
      position: "WR" as const,
      ktcRank: 100,
      averageRank: 120,
      flockRookieRank: null,
      fantasyCalcValue: 2000,
      adpMean: 150,
      fpAdpRank: 130,
    };

    it("uses KTC + Flock + FC dynasty for dynasty", () => {
      const [input] = buildConsensusInputs([row], "dynasty", new Map([["x", 3000]]));
      expect(input.sources).toEqual([
        { source: "ktc", rank: 100 },
        { source: "flock", rank: 120 },
        { source: "fc", value: 3000 },
      ]);
    });

    it("REQ-SRC-11: a redraft value is the one of the redraft board", () => {
      const player = (playerId: string, value: number, adpMean: number, fpAdpRank: number) => ({
        ...row,
        playerId,
        fantasyCalcValue: value,
        adpMean,
        fpAdpRank,
      });
      const rows = [player("a", 1000, 1, 2), player("b", 600, 3, 1), player("c", 200, 2, 3)];
      const out = new ConsensusAggregatorService().aggregate(
        buildConsensusInputs(rows, "redraft"),
        { weights: waiverSourceWeights("redraft", false) },
      );
      // a: 1000 + 1000 + 600 = 2600, b: 600 + 200 + 1000 = 1800, c: 200 + 600 + 200 = 1000.
      expect(out.get("a")!.baseValue).toBeCloseTo(100, 2);
      expect(out.get("b")!.baseValue).toBeCloseTo(69.23, 2);
      expect(out.get("c")!.baseValue).toBeCloseTo(38.46, 2);
    });
  });

  describe("buildWaiverSuggestions", () => {
    it("ranks by score including trending and need boosts, annotating drop and bid", () => {
      const result = buildWaiverSuggestions({
        freeAgents: [
          fa({ playerId: "wr", position: "WR", value: 30 }),
          fa({ playerId: "te", position: "TE", value: 25 }),
          fa({ playerId: "rb", position: "RB", value: 22 }),
        ],
        trendingAdds: new Map([["rb", 1000]]),
        weakest: { QB: 80, RB: 70, WR: 60, TE: 0 },
        drop: { kind: "drop", player: p("bn", "WR", 10) },
        budget: { mode: "faab", budget: 100, used: 0, remaining: 100 },
      });
      expect(result.map((r) => r.playerId)).toEqual(["rb", "te", "wr"]);
      expect(result[0].trendingPart).toBe(WAIVER_WEIGHTS.trendingMax);
      expect(result[1].needPart).toBe(WAIVER_WEIGHTS.needMax);
      expect(result[2].netGain).toBe(20);
      expect(result[0].bid).not.toBeNull();
    });

    it("omits need, drop and bid without a user roster", () => {
      const [r] = buildWaiverSuggestions({
        freeAgents: [fa()],
        trendingAdds: new Map(),
        weakest: null,
        drop: null,
        budget: null,
      });
      expect(r.score).toBe(30);
      expect(r.netGain).toBeNull();
      expect(r.bid).toBeNull();
    });
  });
});
