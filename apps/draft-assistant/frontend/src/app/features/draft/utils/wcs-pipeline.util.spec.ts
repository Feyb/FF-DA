/// <reference types="jasmine" />

import { buildMockRow } from "../../mock-draft/mock-draft.testing";
import {
  buildConsensusInputs,
  buildRosterFillInfo,
  buildSchemeFitInputs,
  computeNeedMultipliers,
  computeStarterSlotNeeds,
  recentNflRound,
} from "./wcs-pipeline.util";
import { positionStarterNeeds } from "./starter-needs.util";
import type { DraftPlayerRow } from "../../../core/models";
import { type DraftMode, sourceWeights, NEED_LIMITS } from "../config/mode-weights";
import { ConsensusAggregatorService } from "../../../core/services/consensus-aggregator.service";

describe("wcs-pipeline.util", () => {
  it("recentNflRound names the round only in the first three seasons", () => {
    const picks = new Map([["a", { round: 1 }]]);
    expect(recentNflRound({ playerId: "a", yearsExp: 2 }, picks)).toBe(1);
    expect(recentNflRound({ playerId: "a", yearsExp: 3 }, picks)).toBeNull();
    expect(recentNflRound({ playerId: "b", yearsExp: 0 }, picks)).toBeNull();
  });

  it("buildRosterFillInfo counts configured starters and the user's picks", () => {
    const rows = [
      buildMockRow({ playerId: "a", position: "RB" }),
      buildMockRow({ playerId: "b", position: "WR" }),
      buildMockRow({ playerId: "c", position: "RB" }),
    ];
    const { configuredByPos, filledByPos } = buildRosterFillInfo(
      ["QB", "RB", "RB", "FLEX", "BN"],
      [
        { roster_id: 1, player_id: "a" },
        { roster_id: 2, player_id: "b" },
      ],
      1,
      rows,
      ["c"],
    );
    expect(configuredByPos).toEqual({ QB: 1, RB: 2, FLEX: 1 });
    expect(filledByPos).toEqual({ RB: 2 });
  });

  it("buildConsensusInputs skips rows without sources", () => {
    const inputs = buildConsensusInputs(
      [
        buildMockRow({ playerId: "a", fantasyCalcValue: 50, adpMean: 3 }),
        buildMockRow({
          playerId: "b",
          ktcRank: null,
          averageRank: null,
          fpAdpRank: null,
        }),
      ],
      "startup",
    );
    expect(inputs.length).toBe(1);
    expect(inputs[0].sources.map((s) => s.source)).toEqual([
      "ktc",
      "flock",
      "fantasycalc",
      "fpAdp",
      "ffcAdp",
    ]);
  });

  it("REQ-WCS-02: a FantasyPros rookie place is worth as much as the same Flock rookie place", () => {
    const valueOf = (over: Partial<DraftPlayerRow>, mode: DraftMode) => {
      const only = { ktcRank: null, averageRank: null, fpAdpRank: null, flockRookieRank: null };
      const rows = [
        buildMockRow({ playerId: "first", ...only, fpAdpRank: 1 }),
        buildMockRow({ playerId: "tenth", ...only, ...over }),
      ];
      return new ConsensusAggregatorService()
        .aggregate(buildConsensusInputs(rows, mode), { weights: sourceWeights(mode, false) })
        .get("tenth")!.baseValue;
    };
    // exp(-9 / 25) for a rookie list, exp(-9 / 100) for a list of all players.
    expect(valueOf({ fpAdpRank: 10 }, "rookie")).toBeCloseTo(69.77, 2);
    expect(valueOf({ flockRookieRank: 10 }, "rookie")).toBeCloseTo(69.77, 2);
    expect(valueOf({ fpAdpRank: 10 }, "startup")).toBeCloseTo(91.39, 2);
  });

  it("values redraft ADP like the FantasyCalc player drafted at that place", () => {
    const inputs = buildConsensusInputs(
      [
        buildMockRow({ playerId: "a", fantasyCalcValue: 1000, adpMean: 2 }),
        buildMockRow({ playerId: "b", fantasyCalcValue: 600, adpMean: 1.5 }),
        buildMockRow({ playerId: "c", fantasyCalcValue: 100, adpMean: 99 }),
      ],
      "redraft",
    );
    const adp = inputs.map((i) => i.sources.find((s) => s.source === "ffcAdp")?.value);
    // 2nd pick = 600, halfway between the 1st and 2nd = 800, past the list = the last value.
    expect(adp).toEqual([600, 800, 100]);
  });

  describe("redraft values from three sources", () => {
    const LIST = { fantasycalc: "fantasyCalcValue", adp: "adpMean", fantasyPros: "fpAdpRank" };
    const redraftValues = (missing?: keyof typeof LIST, superflex = false): number[] => {
      const player = (playerId: string, value: number, adpMean: number, fpAdpRank: number) =>
        buildMockRow({
          playerId,
          fantasyCalcValue: value,
          adpMean,
          fpAdpRank,
          ...(missing ? { [LIST[missing]]: null } : {}),
        });
      const rows = [player("a", 1000, 1, 2), player("b", 600, 3, 1), player("c", 200, 2, 3)];
      const out = new ConsensusAggregatorService().aggregate(
        buildConsensusInputs(rows, "redraft"),
        { weights: sourceWeights("redraft", superflex) },
      );
      return ["a", "b", "c"].map((id) => Number(out.get(id)!.baseValue!.toFixed(2)));
    };

    it("REQ-SRC-10: FantasyCalc, ADP and FantasyPros count one third each", () => {
      // a: 1000 + 1000 + 600 = 2600, b: 600 + 200 + 1000 = 1800, c: 200 + 600 + 200 = 1000.
      expect(redraftValues()).toEqual([100, 69.23, 38.46]);
    });

    it("REQ-SRC-10: when one source is missing, the others share its weight", () => {
      // a: 1000 + 1000 = 2000, b: 600 + 200 = 800, c: 200 + 600 = 800.
      expect(redraftValues("fantasyPros")).toEqual([100, 40, 40]);
      // a: 1000 + 600 = 1600, b: 600 + 1000 = 1600, c: 200 + 200 = 400.
      expect(redraftValues("adp")).toEqual([100, 100, 25]);
      // Without values to read from, a place counts by the rank curve.
      expect(redraftValues("fantasycalc")).toEqual([100, 99.5, 99]);
    });

    it("REQ-SRC-10: in superflex FantasyPros does not count, FantasyCalc and ADP share the weight", () => {
      // a: 1000 + 1000 = 2000, b: 600 + 200 = 800, c: 200 + 600 = 800.
      expect(redraftValues(undefined, true)).toEqual([100, 40, 40]);
      // a: 1000, b: 600, c: 200.
      expect(redraftValues("adp", true)).toEqual([100, 60, 20]);
    });
  });

  it("KTC and Flock do not change a redraft value", () => {
    const aggregate = (over: Partial<DraftPlayerRow>) => {
      const rows = [
        buildMockRow({ playerId: "a", fantasyCalcValue: 1000, adpMean: 1, fpAdpRank: 1 }),
        buildMockRow({
          playerId: "b",
          fantasyCalcValue: 600,
          adpMean: 2,
          fpAdpRank: 2,
          ...over,
        }),
      ];
      return new ConsensusAggregatorService()
        .aggregate(buildConsensusInputs(rows, "redraft"), {
          weights: sourceWeights("redraft", false),
        })
        .get("b")!.baseValue;
    };
    const base = aggregate({});
    expect(base).toBeCloseTo(60, 5);
    expect(aggregate({ ktcRank: 300, averageRank: 300, flockRookieRank: 1 })).toBe(base);
  });

  it("computeNeedMultipliers boosts empty starters and clamps", () => {
    const rows = [
      buildMockRow({ playerId: "qb", position: "QB" }),
      buildMockRow({ playerId: "rb", position: "RB" }),
      buildMockRow({ playerId: "k", position: "TE" }),
    ];
    const out = computeNeedMultipliers(
      rows,
      "startup",
      { QB: 1, RB: 2 },
      { RB: 5 },
      new Map(),
      new Map(),
    );
    // Raw 1.25 is clamped to the startup needMax.
    expect(out.get("qb")).toBeCloseTo(NEED_LIMITS.startup.needMax);
    expect(out.get("rb")).toBeLessThan(1);
    expect(out.get("rb")).toBeGreaterThanOrEqual(NEED_LIMITS.startup.needMin);
    expect(out.get("k")).toBe(1);
  });

  it("computeNeedMultipliers uses league-relative needs in smart mode", () => {
    const rows = [
      buildMockRow({ playerId: "rb", position: "RB" }),
      buildMockRow({ playerId: "wr", position: "WR" }),
      buildMockRow({ playerId: "te", position: "TE" }),
    ];
    const need = (position: "RB" | "WR", rankFraction: number) => ({
      position,
      strength: 0,
      leagueRank: 1,
      teams: 12,
      leagueMedian: 0,
      isNeed: rankFraction > 0.5,
      rankFraction,
    });
    // Slots are all filled, yet the league-worst RB room still gets a boost.
    const out = computeNeedMultipliers(
      rows,
      "rookie",
      { RB: 2, WR: 2, TE: 1 },
      { RB: 4, WR: 4, TE: 2 },
      new Map(),
      new Map(),
      new Map([
        ["RB", need("RB", 1)],
        ["WR", need("WR", 0)],
      ]),
    );
    expect(out.get("rb")).toBeGreaterThan(1);
    expect(out.get("wr")).toBeLessThan(1);
    expect(out.get("te")).toBe(1);
  });

  describe("flex spots in the roster need", () => {
    const need = (configured: Record<string, number>, filled: Record<string, number>) =>
      positionStarterNeeds(configured, filled);

    it("an open FLEX keeps the need for every position it accepts", () => {
      const out = need({ QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1 }, { QB: 1, RB: 2, WR: 2, TE: 1 });
      expect(out.RB).toEqual({ open: 1, capacity: 3, extra: 0 });
      expect(out.TE.open).toBe(1);
      expect(out.QB.open).toBe(0);
    });

    it("a filled FLEX closes it for everybody", () => {
      const out = need({ QB: 1, RB: 2, WR: 2, TE: 1, FLEX: 1 }, { QB: 1, RB: 3, WR: 2, TE: 1 });
      expect(out.RB.open).toBe(0);
      expect(out.WR.open).toBe(0);
      expect(out.RB.extra).toBe(0);
    });

    it("a superflex league needs a second QB, a normal one does not", () => {
      const rows = [buildMockRow({ playerId: "qb", position: "QB" })];
      const mult = (configured: Record<string, number>) =>
        computeNeedMultipliers(rows, "startup", configured, { QB: 1 }, new Map(), new Map()).get(
          "qb",
        )!;
      expect(mult({ QB: 1, SUPER_FLEX: 1 })).toBeGreaterThan(1);
      expect(mult({ QB: 1 })).toBe(1);
    });

    it("lowers the need only beyond the starters plus one backup", () => {
      const league = { RB: 2, FLEX: 1 };
      expect(need(league, { RB: 4 }).RB.extra).toBe(0);
      expect(need(league, { RB: 6 }).RB.extra).toBe(2);
    });

    it("supports the narrow flex types", () => {
      const slots = computeStarterSlotNeeds({ RB: 1, WR: 1, WRRB_FLEX: 1, REC_FLEX: 1 }, { WR: 3 });
      expect(slots.map((n) => [n.position, n.remaining])).toEqual([
        ["RB", 1],
        ["WR", 0],
        ["WRRB_FLEX", 0],
        ["REC_FLEX", 0],
      ]);
    });
  });

  it("builds scheme-fit inputs per row", () => {
    expect(buildSchemeFitInputs([buildMockRow({ playerId: "a" })])[0].aDot).toBeNull();
  });
});
