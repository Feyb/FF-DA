import type { TradeAsset, TradeTeamInput } from "../../../core/models/trade.models";
import { consolidatedValue, isFair } from "../trade-engine.util";
import {
  CALC_MAX_ASSETS,
  calcQueryFor,
  decodeCalcSelection,
  encodeCalcSelection,
  evaluateCalcTrade,
  findBalanceCandidates,
  resolveSideAssets,
  tradeVerdict,
} from "./trade-calculator.util";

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

const pick = (id: string, value: number): TradeAsset => ({
  id,
  kind: "pick",
  name: id,
  position: "PICK",
  age: null,
  dynastyValue: value,
  redraftValue: 0,
  season: "2027",
  round: 1,
});

const team = (
  rosterId: number,
  assets: TradeAsset[],
  opts: Partial<TradeTeamInput> = {},
): TradeTeamInput => ({
  rosterId,
  ownerName: `Team ${rosterId}`,
  assets,
  inactivePlayerIds: [],
  otherActivePlayers: 0,
  direction: "contend",
  ...opts,
});

const SLOTS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "BN", "BN"];

describe("trade-calculator.util", () => {
  describe("tradeVerdict", () => {
    it("is fair within ±10 %", () => {
      expect(tradeVerdict(0, "Bob").label).toBe("Fair");
      expect(tradeVerdict(0.1, "Bob").level).toBe("fair");
      expect(tradeVerdict(-0.1, "Bob").level).toBe("fair");
    });

    it("slightly favours a side up to 20 %", () => {
      expect(tradeVerdict(0.15, "Bob")).toEqual({
        level: "slight",
        favours: "you",
        label: "Slightly favours you",
      });
      expect(tradeVerdict(-0.2, "Bob").label).toBe("Slightly favours Bob");
    });

    it("favours a side above 20 %", () => {
      expect(tradeVerdict(0.21, "Bob").label).toBe("Favours you");
      expect(tradeVerdict(-0.5, "Bob")).toEqual({
        level: "strong",
        favours: "partner",
        label: "Favours Bob",
      });
    });
  });

  describe("findBalanceCandidates", () => {
    it("returns the cheapest assets that bring the trade into the fair band", () => {
      const pool = [
        player("a", "RB", 500),
        player("b", "WR", 3000),
        player("c", "WR", 4000),
        player("d", "TE", 4500),
        player("e", "QB", 9000),
      ];
      const receiverAdjusted = consolidatedValue([8000]);
      const result = findBalanceCandidates({
        adderValues: [5000],
        receiverAdjusted,
        pool,
        key: "dynastyValue",
      });
      expect(result.length).toBeGreaterThan(0);
      expect(result.length).toBeLessThanOrEqual(3);
      for (const c of result) {
        expect(isFair(consolidatedValue([5000, c.dynastyValue]), receiverAdjusted)).toBeTrue();
      }
      // ascending by value, and "a" (too small) / "e" (overshoots) are excluded
      expect(result.map((r) => r.id)).not.toContain("a");
      expect(result.map((r) => r.id)).not.toContain("e");
      const values = result.map((r) => r.dynastyValue);
      expect(values).toEqual([...values].sort((x, y) => x - y));
    });

    it("returns nothing when no single asset balances it", () => {
      expect(
        findBalanceCandidates({
          adderValues: [],
          receiverAdjusted: 10000,
          pool: [player("a", "RB", 100)],
          key: "dynastyValue",
        }),
      ).toEqual([]);
    });

    it("respects the limit", () => {
      const pool = [6000, 6100, 6200, 6300, 6400].map((v, i) => player(`p${i}`, "WR", v));
      const result = findBalanceCandidates({
        adderValues: [],
        receiverAdjusted: 6200,
        pool,
        key: "dynastyValue",
        limit: 2,
      });
      expect(result.map((r) => r.id)).toEqual(["p0", "p1"]);
    });
  });

  describe("encode/decode", () => {
    it("round-trips", () => {
      const sel = { partnerRosterId: 4, give: ["123", "pick:2027:1:4"], get: ["456"] };
      expect(decodeCalcSelection(encodeCalcSelection(sel))).toEqual(sel);
    });

    it("handles empty sides", () => {
      expect(decodeCalcSelection("3~~")).toEqual({ partnerRosterId: 3, give: [], get: [] });
    });

    it("REQ-BS-13: puts a player on the side of his team, without a partner for my own", () => {
      expect(calcQueryFor("42", 5, 1)).toEqual({ calc: "5~~42" });
      expect(calcQueryFor("42", 1, 1)).toEqual({ calc: "~42~" });
      expect(decodeCalcSelection("~42~")).toEqual({ partnerRosterId: null, give: ["42"], get: [] });
    });

    it("rejects malformed input", () => {
      expect(decodeCalcSelection(null)).toBeNull();
      expect(decodeCalcSelection("")).toBeNull();
      expect(decodeCalcSelection("abc~1~2")).toBeNull();
      expect(decodeCalcSelection("0~1~2")).toBeNull();
      expect(decodeCalcSelection("1~2")).toBeNull();
    });

    it("drops invalid ids, dedupes and caps each side", () => {
      const many = Array.from({ length: 9 }, (_, i) => `${i + 1}`).join(",");
      const sel = decodeCalcSelection(`2~1,1,<x>,${many}~1,99`);
      expect(sel?.give.length).toBe(CALC_MAX_ASSETS);
      expect(sel?.give[0]).toBe("1");
      expect(sel?.give).not.toContain("<x>");
      // an id cannot be on both sides
      expect(sel?.get).toEqual(["99"]);
    });
  });

  describe("resolveSideAssets", () => {
    it("prefers own assets, falls back to any-player pool, drops unknown", () => {
      const own = [player("1", "RB", 100), pick("pick:2027:1:1", 50)];
      const any = [player("9", "WR", 300), pick("pick:x", 10)];
      const result = resolveSideAssets(["1", "9", "pick:x", "zzz", "pick:2027:1:1"], own, any);
      expect(result.map((a) => a.id)).toEqual(["1", "9", "pick:2027:1:1"]);
    });
  });

  describe("evaluateCalcTrade", () => {
    const userAssets = [
      player("uqb", "QB", 6000),
      player("urb1", "RB", 7000),
      player("urb2", "RB", 3000),
      player("uwr1", "WR", 5000),
      player("uwr2", "WR", 2000),
      player("ute", "TE", 1500),
      player("ubench", "WR", 1000),
      pick("pick:2027:1:1", 4000),
    ];
    const partnerAssets = [
      player("pqb", "QB", 5000),
      player("prb1", "RB", 4000),
      player("prb2", "RB", 2500),
      player("pwr1", "WR", 9000),
      player("pwr2", "WR", 3000),
      player("pte", "TE", 2000),
      player("pbench", "RB", 800),
    ];
    const base = {
      user: team(1, userAssets),
      partner: team(2, partnerAssets, { ownerName: "Bob" }),
      rosterPositions: SLOTS,
      fairnessKey: "dynastyValue" as const,
      leagueRanks: new Map<string, number>(),
    };

    it("returns null with no assets", () => {
      expect(evaluateCalcTrade({ ...base, give: [], get: [] })).toBeNull();
    });

    it("computes raw and adjusted values, fairness and verdict", () => {
      const give = [userAssets[1], userAssets[2]]; // 7000 + 3000
      const get = [partnerAssets[3]]; // 9000
      const r = evaluateCalcTrade({ ...base, give, get })!;
      expect(r.giveRaw).toBe(10000);
      expect(r.getRaw).toBe(9000);
      expect(r.giveAdjusted).toBeCloseTo(consolidatedValue([7000, 3000]), 6);
      expect(r.getAdjusted).toBe(9000);
      expect(r.fairnessPct).toBeCloseTo((9000 - r.giveAdjusted) / Math.max(9000, r.giveAdjusted));
      expect(r.verdict.level).toBe("fair");
      expect(r.balance).toBeNull();
      expect(r.reasons.length).toBeGreaterThan(0);
    });

    it("computes team-score changes using each side's direction", () => {
      const give = [userAssets[7]]; // pick
      const get = [partnerAssets[6]]; // bench RB
      const r = evaluateCalcTrade({
        ...base,
        user: team(1, userAssets, { direction: "rebuild" }),
        give,
        get,
      })!;
      // rebuild: Σ dynastyValue × age factor (pick 1.1, age-25 RB 1.075)
      expect(r.user.before - r.user.after).toBeCloseTo(4000 * 1.1 - 800 * 1.075, 6);
      // partner contends: the pick adds no lineup value; losing a bench RB costs depth only
      expect(r.partner.gain).toBeLessThanOrEqual(0);
    });

    it("suggests balance candidates from the side receiving more", () => {
      const give = [userAssets[6]]; // 1000
      const get = [partnerAssets[0]]; // 5000 → user receives far more
      const r = evaluateCalcTrade({ ...base, give, get })!;
      expect(r.verdict.label).toBe("Favours you");
      expect(r.balance?.adder).toBe("you");
      const ids = r.balance!.candidates.map((c) => c.id);
      expect(ids.length).toBeGreaterThan(0);
      expect(ids).not.toContain("ubench");
      for (const c of r.balance!.candidates) {
        expect(userAssets.some((a) => a.id === c.id)).toBeTrue();
        expect(isFair(consolidatedValue([1000, c.dynastyValue]), 5000)).toBeTrue();
      }
    });

    it("treats hypothetical assets as owned by the sending side", () => {
      const outsider = player("x", "WR", 8000);
      const r = evaluateCalcTrade({ ...base, give: [], get: [outsider] })!;
      // partner "had" x before and loses it
      expect(r.partner.after).toBeLessThan(r.partner.before);
      expect(r.user.after).toBeGreaterThan(r.user.before);
    });

    it("flags roster-limit violations", () => {
      const tight = ["QB", "RB", "WR"]; // max 3 active
      const r = evaluateCalcTrade({
        ...base,
        user: team(1, [player("a", "QB", 1), player("b", "RB", 1), player("c", "WR", 1)]),
        partner: team(2, [player("d", "QB", 1), player("e", "RB", 1), player("f", "WR", 1)]),
        rosterPositions: tight,
        give: [],
        get: [player("d", "QB", 1), player("e", "RB", 1)],
      })!;
      expect(r.rosterLimitExceeded).toEqual(["you"]);
    });
  });
});
