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
    expect(out.get("qb")).toBeCloseTo(1.25);
    expect(out.get("rb")).toBeLessThan(1);
    expect(out.get("k")).toBe(1);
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
    expect(wcs).toBeCloseTo(50 * 0.9 * 1.2 * (1 + 0.2 + 0.1 + 0.1 + 0.2));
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
      jasmine.objectContaining({ age: 23, effScore: 0.5, schemeFit: 0.1, nflRound: 1 }),
    );
  });
});
