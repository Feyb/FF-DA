/// <reference types="jasmine" />

import { buildMockRow } from "../../mock-draft/mock-draft.testing";
import {
  buildConsensusInputs,
  buildContextModInputs,
  buildRosterFillInfo,
  buildSchemeFitInputs,
  buildTierCliffInfo,
  calcPicksUntilMyTurn,
  combineWcs,
  computeNeedMultipliers,
} from "./wcs-pipeline.util";
import { WCS_LIMITS, type DraftMode } from "../config/mode-weights";
import { contextModFor } from "./context-mod.util";
import { ConsensusAggregatorService } from "../../../core/services/consensus-aggregator.service";

describe("wcs-pipeline.util", () => {
  it("calcPicksUntilMyTurn handles snake turns", () => {
    expect(calcPicksUntilMyTurn(1, 1, 4)).toBe(0);
    expect(calcPicksUntilMyTurn(2, 1, 4)).toBe(6);
    expect(calcPicksUntilMyTurn(4, 4, 4)).toBe(0);
    expect(calcPicksUntilMyTurn(5, 4, 4)).toBe(0);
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
    const inputs = buildConsensusInputs([
      buildMockRow({ playerId: "a", fantasyCalcValue: 50, adpMean: 3 }),
      buildMockRow({
        playerId: "b",
        ktcRank: null,
        averageRank: null,
        fpAdpRank: null,
      }),
    ]);
    expect(inputs.length).toBe(1);
    expect(inputs[0].sources.map((s) => s.source)).toEqual([
      "ktc",
      "flock",
      "fantasycalc",
      "fpAdp",
      "ffcAdp",
    ]);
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
    expect(out.get("qb")).toBeCloseTo(WCS_LIMITS.startup.needMax);
    expect(out.get("rb")).toBeLessThan(1);
    expect(out.get("rb")).toBeGreaterThanOrEqual(WCS_LIMITS.startup.needMin);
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

  it("combineWcs matches the documented formula", () => {
    const wcs = combineWcs({
      baseValue: 50,
      cliffRaw: 10,
      pAvail: 0.5,
      runHeat: 0.1,
      vnp: 0.2,
      needMult: 1.2,
      contextMod: 0.9,
    });
    // cliff 10/50 = 0.2 → capped 0.15; vnp 0.2 → capped 0.15; valueDelta 0.1; runHeat 0.1.
    // Bracket 1.5 → capped at bracketMax 1.25.
    expect(wcs).toBeCloseTo(50 * 0.9 * 1.2 * 1.25);
    const small = combineWcs({
      baseValue: 50,
      cliffRaw: 2,
      pAvail: undefined,
      runHeat: 0,
      vnp: 0.05,
      needMult: 1,
      contextMod: 1,
    });
    expect(small).toBeCloseTo(50 * (1 + 0.04 + 0.05));
    expect(
      combineWcs({
        baseValue: 0,
        cliffRaw: 5,
        pAvail: undefined,
        runHeat: 0,
        vnp: 0,
        needMult: 1,
        contextMod: 1,
      }),
    ).toBe(0);
  });

  it("buildTierCliffInfo assigns tiers to rows with a base value", () => {
    const rows = Array.from({ length: 6 }, (_, i) =>
      buildMockRow({ playerId: `p${i}`, position: "WR" }),
    );
    const base = new Map(rows.map((r, i) => [r.playerId, { baseValue: 100 - i * 15 }]));
    base.set("p5", { baseValue: null as unknown as number });
    const info = buildTierCliffInfo(rows, base, new Map());
    expect(info.has("p0")).toBeTrue();
    expect(info.has("p5")).toBeFalse();
    expect(info.get("p0")!.tier).toBe(1);
  });

  it("builds scheme-fit and context-mod inputs per row", () => {
    const rows = [buildMockRow({ playerId: "a", age: 23 })];
    expect(buildSchemeFitInputs(rows)[0].aDot).toBeNull();
    const ctx = buildContextModInputs(
      rows,
      new Map([["a", 0.5]]),
      new Map([["a", 0.1]]),
      new Map(),
      new Map([["a", { round: 1 }]]),
    );
    expect(ctx[0]).toEqual(
      jasmine.objectContaining({
        age: 23,
        effScore: 0.5,
        schemeFit: 0.1,
        nflRound: 1,
      }),
    );
  });
  describe("guardrail: elite RB vs. mid-tier TE", () => {
    // Gibbs-like RB1 (overall #2, age 24.8) vs. a TE9-type (overall #110, age 26.5).
    const consensus = new ConsensusAggregatorService().aggregate(
      [
        {
          playerId: "rb1",
          position: "RB",
          sources: [
            { source: "ktc", rank: 2 },
            { source: "flock", rank: 3 },
            { source: "fpAdp", rank: 2 },
            { source: "fantasycalc", value: 9500 },
          ],
        },
        {
          playerId: "te",
          position: "TE",
          sources: [
            { source: "ktc", rank: 110 },
            { source: "flock", rank: 105 },
            { source: "fpAdp", rank: 120 },
            { source: "fantasycalc", value: 3200 },
          ],
        },
        // Pool anchor so FantasyCalc's max is a real #1 asset.
        {
          playerId: "anchor",
          position: "WR",
          sources: [
            { source: "ktc", rank: 1 },
            { source: "flock", rank: 1 },
            { source: "fpAdp", rank: 1 },
            { source: "fantasycalc", value: 10000 },
          ],
        },
      ],
      { weights: { ktc: 0.3, flock: 0.2, fpAdp: 0.2, fantasycalc: 0.25 } },
    );

    for (const mode of ["startup", "rookie", "redraft"] as DraftMode[]) {
      it(`RB1 still outscores the TE in ${mode} mode with every board signal favouring the TE`, () => {
        const lim = WCS_LIMITS[mode];
        const ctx = (position: string, age: number): number =>
          contextModFor(
            {
              playerId: "x",
              position,
              age,
              nflRound: null,
              yearsExp: 5,
              effScore: null,
            },
            mode,
          );
        const rbBase = consensus.get("rb1")!.baseValue!;
        const teBase = consensus.get("te")!.baseValue!;
        // RB: stacked roster (needMin), position run going the other way, negative VNP.
        const rb = combineWcs(
          {
            baseValue: rbBase,
            cliffRaw: 0,
            pAvail: 1,
            runHeat: -0.1,
            vnp: -1,
            needMult: lim.needMin,
            contextMod: ctx("RB", 24.8),
          },
          mode,
        );
        // TE: empty TE slot (needMax), huge cliff, TE run, big VNP, will be gone.
        const te = combineWcs(
          {
            baseValue: teBase,
            cliffRaw: teBase,
            pAvail: 0,
            runHeat: 0.2,
            vnp: 5,
            needMult: lim.needMax,
            contextMod: ctx("TE", 26.5),
          },
          mode,
        );
        expect(rb).toBeGreaterThan(te);
      });
    }
  });
});
