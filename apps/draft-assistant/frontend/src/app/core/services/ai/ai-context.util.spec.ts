import type { DraftPlayerRow } from "../../models";
import type { ExplanationSignals } from "../../../features/draft/score-explanation.util";
import {
  AI_CONTEXT_MAX_AVAILABLE,
  AiDraftContextInput,
  buildDraftContext,
  contextPlayerIds,
  rankAiCandidates,
  serializeDraftContext,
} from "./ai-context.util";

function row(id: string, overrides: Partial<DraftPlayerRow> = {}): DraftPlayerRow {
  return {
    playerId: id,
    fullName: `Player ${id}`,
    position: "WR",
    team: "KC",
    age: 24,
    combinedTier: 2,
    weightedCompositeScore: 71.23456,
    pAvailAtNext: 0.456789,
    adpMean: 12.3456,
    injuryStatus: null,
    ...overrides,
  } as DraftPlayerRow;
}

function signals(overrides: Partial<ExplanationSignals> = {}): ExplanationSignals {
  return {
    baseValue: 80.12345,
    baseValueDivergence: null,
    pAvailAtNext: 0.3333,
    tierCliffScore: null,
    nextTierMeanBaseValue: null,
    thisTierMeanBaseValue: null,
    tier: 2,
    adpDelta: null,
    adpMean: 12.3456,
    currentPickNumber: 15,
    age: 24,
    position: "WR",
    positionRunCount: 1,
    positionRunWindow: 6,
    injuryStatus: undefined,
    ...overrides,
  };
}

function makeInput(
  count: number,
  overrides: Partial<AiDraftContextInput> = {},
): AiDraftContextInput {
  const rows = Array.from({ length: count }, (_, i) => row(String(i + 1)));
  return {
    league: {
      name: "Test League",
      teams: 12,
      superflex: false,
      rosterPositions: ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "BN"],
      draftType: "startup",
      draftMode: "startup",
    },
    currentPick: 15,
    userNextPick: 22,
    userOnClock: false,
    myRoster: [row("900", { position: "QB", fullName: "My QB", team: null })],
    needs: [
      { position: "RB", remaining: 2 },
      { position: "QB", remaining: 0 },
    ],
    recommendedIds: rows.map((r) => r.playerId),
    rowsById: new Map(rows.map((r) => [r.playerId, r] as const)),
    signalsByPlayer: new Map(rows.map((r) => [r.playerId, signals()] as const)),
    explanationsByPlayer: new Map([["1", "🌱 Young (24): rising side of the WR curve"]]),
    ...overrides,
  };
}

describe("buildDraftContext", () => {
  it("keeps only the top 30 recommendations in order", () => {
    const ctx = buildDraftContext(makeInput(45));
    expect(ctx.available.length).toBe(AI_CONTEXT_MAX_AVAILABLE);
    expect(ctx.available[0].id).toBe("1");
    expect(ctx.available[0].rank).toBe(1);
    expect(ctx.available[29].id).toBe("30");
    expect(ctx.available[29].rank).toBe(30);
  });

  it("appends the focus player when it is outside the top 30", () => {
    const ctx = buildDraftContext(makeInput(45, { focusPlayerId: "40" }));
    expect(ctx.available.length).toBe(31);
    expect(ctx.available[30].id).toBe("40");
    expect(ctx.available[30].rank).toBe(40);
    expect(ctx.focusPlayerId).toBe("40");
  });

  it("does not duplicate a focus player already in the top 30", () => {
    const ctx = buildDraftContext(makeInput(10, { focusPlayerId: "3" }));
    expect(ctx.available.length).toBe(10);
    expect(ctx.available.filter((p) => p.id === "3").length).toBe(1);
  });

  it("appends a focus player that is not in recommendations at all", () => {
    const input = makeInput(3);
    const rowsById = new Map(input.rowsById);
    rowsById.set("77", row("77", { position: "RB" }));
    const ctx = buildDraftContext({ ...input, rowsById, focusPlayerId: "77" });
    expect(ctx.available.map((p) => p.id)).toEqual(["1", "2", "3", "77"]);
    expect(ctx.available[3].rank).toBe(4);
  });

  it("drops null and undefined fields", () => {
    const ctx = buildDraftContext(makeInput(2));
    const json = JSON.parse(serializeDraftContext(ctx));
    // injury null, baseValueDivergence null, injuryStatus undefined
    expect("injury" in json.available[0]).toBeFalse();
    expect("baseValueDivergence" in json.available[0].signals).toBeFalse();
    expect("injuryStatus" in json.available[0].signals).toBeFalse();
    // roster team null dropped, ruleExplanation missing for player 2 dropped
    expect("team" in json.myRoster[0]).toBeFalse();
    expect("ruleExplanation" in json.available[1]).toBeFalse();
    expect(json.available[0].ruleExplanation).toContain("Young");
    // no focus player → no key
    expect("focusPlayerId" in json).toBeFalse();
    expect(serializeDraftContext(ctx)).not.toContain("null");
  });

  it("rounds numbers to 2 decimals", () => {
    const ctx = buildDraftContext(makeInput(1));
    const p = ctx.available[0];
    expect(p.wcs).toBe(71.23);
    expect(p.pAvailAtNext).toBe(0.46);
    expect(p.adp).toBe(12.35);
    expect(p.signals.baseValue).toBe(80.12);
    expect(p.signals.pAvailAtNext).toBe(0.33);
  });

  it("sets the superflex flag and fixed scoring settings", () => {
    const base = makeInput(1);
    const ctx = buildDraftContext({
      ...base,
      league: { ...base.league, superflex: true },
    });
    expect(ctx.league.superflex).toBeTrue();
    expect(ctx.league.scoring).toBe("half_ppr");
    expect(ctx.league.passTd).toBe(6);
    expect(buildDraftContext(makeInput(1)).league.superflex).toBeFalse();
  });

  it("computes pick state and maps needs", () => {
    const ctx = buildDraftContext(makeInput(1));
    expect(ctx.pick).toEqual({ current: 15, userNext: 22, picksUntilUser: 7, round: 2 });
    expect(ctx.needs).toEqual([
      { pos: "RB", need: 2 },
      { pos: "QB", need: 0 },
    ]);
  });

  it("serializes without pretty-printing", () => {
    const ctx = buildDraftContext(makeInput(2));
    const json = serializeDraftContext(ctx);
    expect(json).toBe(JSON.stringify(ctx));
    expect(json).not.toContain("\n");
    expect(json).toContain('"league":{"name":"Test League"');
  });

  it("lists roster + available ids as known Player reference ids", () => {
    const ctx = buildDraftContext(makeInput(2));
    expect(contextPlayerIds(ctx)).toEqual(["900", "1", "2"]);
  });
});

describe("rankAiCandidates", () => {
  it("puts recommendations first, then fills by WCS desc, skipping picked", () => {
    const rows = [
      row("a", { weightedCompositeScore: 50 }),
      row("b", { weightedCompositeScore: 90 }),
      row("c", { weightedCompositeScore: 70 }),
      row("d", { weightedCompositeScore: 95 }),
      row("e", { weightedCompositeScore: null as unknown as number }),
    ];
    const ids = rankAiCandidates({
      recommendedIds: ["a", "x"],
      rows,
      pickedIds: new Set(["d", "x"]),
      rookiesOnly: false,
    });
    expect(ids).toEqual(["a", "b", "c", "e"]);
  });

  it("caps at the context limit and respects rookies-only", () => {
    const rows = Array.from({ length: 50 }, (_, i) =>
      row(String(i), { weightedCompositeScore: i, rookie: i % 2 === 0 } as Partial<DraftPlayerRow>),
    );
    expect(
      rankAiCandidates({ recommendedIds: [], rows, pickedIds: new Set(), rookiesOnly: false })
        .length,
    ).toBe(AI_CONTEXT_MAX_AVAILABLE);
    const rookies = rankAiCandidates({
      recommendedIds: [],
      rows,
      pickedIds: new Set(),
      rookiesOnly: true,
    });
    expect(rookies.length).toBe(25);
    expect(rookies[0]).toBe("48");
  });
});
