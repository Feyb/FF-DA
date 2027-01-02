import type { TradeAsset, TradeTeamInput } from "../../core/models/trade.models";
import {
  activeCount,
  maxActiveRoster,
  ageFactor,
  computeLineup,
  consolidatedValue,
  dedupeSubsetTrades,
  fairnessPct,
  generateTradesForPartner,
  isFair,
  lineupScore,
  rebuildScore,
  relativeGain,
  respectsRosterLimit,
  runTradeEngine,
  selectTopOverall,
  subsets,
  tradeId,
} from "./trade-engine.util";

const player = (
  id: string,
  position: string,
  value: number,
  opts: Partial<TradeAsset> = {},
): TradeAsset => ({
  id,
  kind: "player",
  name: id,
  position,
  age: 25,
  dynastyValue: value,
  redraftValue: value,
  ...opts,
});

const team = (
  rosterId: number,
  assets: TradeAsset[],
  direction: TradeTeamInput["direction"] = "contend",
): TradeTeamInput => ({
  rosterId,
  ownerName: `Team ${rosterId}`,
  assets,
  inactivePlayerIds: [],
  otherActivePlayers: 0,
  direction,
});

describe("trade-engine.util", () => {
  describe("computeLineup", () => {
    it("fills dedicated slots first, then FLEX, then SUPER_FLEX", () => {
      const assets = [
        player("qb1", "QB", 9000),
        player("qb2", "QB", 8000),
        player("rb1", "RB", 7000),
        player("rb2", "RB", 6000),
        player("wr1", "WR", 5000),
        player("te1", "TE", 1000),
      ];
      const result = computeLineup(
        assets,
        ["QB", "RB", "WR", "TE", "FLEX", "SUPER_FLEX", "BN", "K", "DEF"],
        "redraftValue",
      );
      const byLabel = Object.fromEntries(result.slots.map((s) => [s.label, s.asset?.id]));
      expect(byLabel["QB1"]).toBe("qb1");
      expect(byLabel["RB1"]).toBe("rb1");
      expect(byLabel["FLEX"]).toBe("rb2");
      expect(byLabel["SUPERFLEX"]).toBe("qb2");
      expect(result.slots.length).toBe(6);
    });

    it("adds 0.15 × top-N bench depth where N = flex-type slots", () => {
      const assets = [
        player("rb1", "RB", 5000),
        player("rb2", "RB", 4000),
        player("rb3", "RB", 3000),
        player("rb4", "RB", 2000),
      ];
      // RB + FLEX → starters 5000 + 4000, N = 1 → bench 3000
      expect(lineupScore(assets, ["RB", "FLEX", "BN", "BN"], "redraftValue")).toBeCloseTo(
        9000 + 0.15 * 3000,
      );
    });

    it("leaves a slot empty (value 0) when no eligible player exists and ignores picks", () => {
      const pick: TradeAsset = { ...player("p", "PICK", 9999), kind: "pick" };
      const result = computeLineup([pick], ["QB"], "redraftValue");
      expect(result.slots[0].asset).toBeNull();
      expect(result.score).toBe(0);
    });
  });

  describe("rebuild score", () => {
    it("applies the age factors", () => {
      expect(ageFactor(player("a", "RB", 1, { age: 24 }))).toBe(1.15);
      expect(ageFactor(player("a", "WR", 1, { age: 28 }))).toBe(1);
      expect(ageFactor(player("a", "QB", 1, { age: 40 }))).toBe(0.75);
      expect(ageFactor({ ...player("p", "PICK", 1), kind: "pick" })).toBe(1.1);
      expect(rebuildScore([player("a", "RB", 1000, { age: 22 })])).toBeCloseTo(1150);
    });
  });

  it("the age factor falls gradually, not at one birthday", () => {
    const rb = [24, 25, 26, 27, 28, 29, 30].map((age) => ageFactor(player("a", "RB", 1, { age })));
    [1.15, 1.075, 1, 0.9, 0.8, 0.7, 0.7].forEach((f, i) => expect(rb[i]).toBeCloseTo(f, 6));
  });

  it("the lineup is the best one with overlapping flex slots", () => {
    const assets = [player("w", "WR", 100), player("r", "RB", 90), player("t", "TE", 10)];
    expect(computeLineup(assets, ["WRRB_FLEX", "REC_FLEX"], "redraftValue").starterTotal).toBe(190);
  });

  describe("fairness", () => {
    it("2 × 5000 consolidates to ≈ 7937 (less than one 10000 player)", () => {
      expect(consolidatedValue([5000, 5000])).toBeCloseTo(7937, 0);
      expect(consolidatedValue([10000])).toBeCloseTo(10000);
    });

    it("band edges: 9.9 % in, 10.1 % out", () => {
      expect(isFair(10000, 9010)).toBeTrue(); // 9.9 %
      expect(isFair(10000, 8990)).toBeFalse(); // 10.1 %
      expect(isFair(10000, 10000)).toBeTrue();
    });

    it("fairnessPct is signed toward the user", () => {
      expect(fairnessPct(9000, 10000)).toBeCloseTo(0.1);
      expect(fairnessPct(10000, 9000)).toBeCloseTo(-0.1);
    });
  });

  describe("roster limit", () => {
    const none = new Set<string>();
    it("rejects when the result is above max and above the current count", () => {
      expect(
        respectsRosterLimit(
          20,
          [player("a", "RB", 1)],
          [player("b", "RB", 1), player("c", "RB", 1)],
          none,
          20,
        ),
      ).toBeFalse();
    });
    it("counts players without a value and leaves out IR, taxi and picks", () => {
      const roster: TradeTeamInput = {
        ...team(1, [player("a", "RB", 1), player("zero", "RB", 0), player("ir", "WR", 5)]),
        inactivePlayerIds: ["ir"],
        otherActivePlayers: 2, // K and DEF
      };
      expect(activeCount(roster)).toBe(4);
      expect(maxActiveRoster(["QB", "K", "BN", "BN", "IR"])).toBe(4);
    });
    it("allows an already-full roster to make an even trade", () => {
      expect(
        respectsRosterLimit(22, [player("a", "RB", 1)], [player("b", "RB", 1)], none, 20),
      ).toBeTrue();
    });
    it("picks do not count, and IR players sent do not free a spot", () => {
      const pick: TradeAsset = { ...player("p", "PICK", 1), kind: "pick" };
      expect(respectsRosterLimit(20, [pick], [player("b", "RB", 1)], none, 20)).toBeFalse();
      expect(
        respectsRosterLimit(
          20,
          [player("ir", "RB", 1)],
          [player("b", "RB", 1)],
          new Set(["ir"]),
          20,
        ),
      ).toBeFalse();
      expect(respectsRosterLimit(19, [pick], [player("b", "RB", 1)], none, 20)).toBeTrue();
    });
  });

  it("relativeGain handles a zero baseline", () => {
    expect(relativeGain(100, 110)).toBeCloseTo(0.1);
    expect(relativeGain(0, 5)).toBe(1);
    expect(relativeGain(0, 0)).toBe(0);
  });

  it("subsets enumerates sizes 1..max", () => {
    expect(subsets([1, 2, 3, 4], 3).length).toBe(4 + 6 + 4);
  });

  describe("generateTradesForPartner", () => {
    const positions = ["QB", "RB", "WR", "BN", "BN", "BN", "BN"];

    it("only returns fair trades where both teams gain", () => {
      // User is deep at RB, needs a WR; partner the reverse.
      const user = team(1, [
        player("uqb", "QB", 5000),
        player("urb1", "RB", 6000),
        player("urb2", "RB", 5800),
        player("uwr", "WR", 1000),
      ]);
      const partner = team(2, [
        player("pqb", "QB", 5000),
        player("prb", "RB", 1000),
        player("pwr1", "WR", 6000),
        player("pwr2", "WR", 5900),
      ]);
      const trades = generateTradesForPartner(user, partner, positions, "dynastyValue");
      expect(trades.length).toBeGreaterThan(0);
      for (const t of trades) {
        expect(t.userGain).toBeGreaterThan(0);
        expect(t.partnerGain).toBeGreaterThan(0);
        expect(Math.abs(t.fairnessPct)).toBeLessThanOrEqual(0.1 + 1e-9);
        expect(t.score).toBeCloseTo(0.7 * t.userGain + 0.3 * t.partnerGain);
        expect(t.reasons.length).toBeGreaterThan(0);
      }
      // Best trade: a surplus RB for a WR.
      expect(trades[0].give.map((a) => a.position)).toEqual(["RB"]);
      expect(trades[0].get.map((a) => a.position)).toEqual(["WR"]);
    });

    it("returns nothing when no trade helps both sides", () => {
      const user = team(1, [player("a", "QB", 5000)]);
      const partner = team(2, [player("b", "QB", 5000)]);
      expect(generateTradesForPartner(user, partner, ["QB"], "dynastyValue")).toEqual([]);
    });
  });

  describe("dedupeSubsetTrades", () => {
    const a = player("a", "RB", 1);
    const b = player("b", "RB", 1);
    const c = player("c", "WR", 1);
    const make = (give: TradeAsset[], get: TradeAsset[], score: number) => ({
      id: tradeId(2, give, get),
      partnerRosterId: 2,
      partnerName: "x",
      give,
      get,
      fairnessPct: 0,
      userGain: score,
      partnerGain: score,
      score,
      reasons: [],
    });

    it("drops a bigger trade when a subset scores ≥ 95 % of it", () => {
      const small = make([a], [c], 0.096);
      const big = make([a, b], [c], 0.1);
      expect(dedupeSubsetTrades([small, big]).map((t) => t.id)).toEqual([small.id]);
    });

    it("keeps the bigger trade when the subset is clearly worse", () => {
      const small = make([a], [c], 0.09);
      const big = make([a, b], [c], 0.1);
      expect(dedupeSubsetTrades([small, big]).length).toBe(2);
    });
  });

  it("selectTopOverall and runTradeEngine report progress", () => {
    const user = team(1, [
      player("u", "RB", 5000),
      player("u2", "RB", 4900),
      player("uw", "WR", 100),
    ]);
    const p1 = team(2, [
      player("w", "WR", 5000),
      player("w2", "WR", 4900),
      player("pr", "RB", 100),
    ]);
    const p2 = team(3, [player("x", "QB", 10)]);
    const messages = [
      ...runTradeEngine({
        user,
        partners: [p1, p2],
        rosterPositions: ["RB", "WR", "BN", "BN"],
        fairnessKey: "dynastyValue",
      }),
    ];
    expect(messages.slice(0, 2)).toEqual([
      { type: "progress", done: 1, total: 2 },
      { type: "progress", done: 2, total: 2 },
    ]);
    const result = messages.flatMap((m) => (m.type === "result" ? m.trades : []));
    expect(messages.length).toBe(3);
    expect(selectTopOverall(result, 1).length).toBeLessThanOrEqual(1);
  });
});
