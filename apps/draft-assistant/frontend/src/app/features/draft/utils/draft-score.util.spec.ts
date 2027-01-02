import { DraftPlayerRow } from "../../../core/models";
import { ConsensusAggregatorService } from "../../../core/services/consensus-aggregator.service";
import { buildMockRow } from "../../mock-draft/mock-draft.testing";
import {
  expectedPicks,
  prepareBoard,
  rankingTiers,
  scoreBoard,
  sortByRanking,
  waitingBonus,
} from "./draft-score.util";

const row = (playerId: string, over: Partial<DraftPlayerRow> = {}): DraftPlayerRow =>
  buildMockRow({
    playerId,
    fullName: playerId,
    ktcRank: null,
    averageRank: null,
    fpAdpRank: null,
    flockAverageTier: null,
    ...over,
  });
const values = (entries: Record<string, number>) =>
  new Map(Object.entries(entries).map(([k, v]) => [k, { baseValue: v, divergence: null }]));
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

describe("waitingBonus", () => {
  it("is half the relative loss of waiting", () => {
    expect(waitingBonus(60, 50)).toBeCloseTo(0.0833, 4);
  });
  it("is never negative and never above 15 %", () => {
    expect(waitingBonus(50, 60)).toBe(0);
    expect(waitingBonus(60, 10)).toBe(0.15);
    expect(waitingBonus(0, 0)).toBe(0);
  });
});

describe("rankingTiers", () => {
  const base = values({ a: 100, b: 90, c: 50, d: 40, x: 52, y: 97 });

  it("uses Flock tiers and places other players by value", () => {
    const rows = [
      row("a", { flockAverageTier: 1 }),
      row("b", { flockAverageTier: 1 }),
      row("c", { flockAverageTier: 2 }),
      row("d", { flockAverageTier: 3 }),
      row("x"),
      row("y"),
    ];
    const tiers = rankingTiers(rows, base, "startup", null);
    expect(tiers.get("x")).toBe(2);
    expect(tiers.get("y")).toBe(1);
  });

  it("uses the rookie tier in a rookie draft", () => {
    const rows = [
      row("a", { flockAverageTier: 5, flockRookieTier: 1, rookie: true }),
      row("b", { flockAverageTier: 1, flockRookieTier: 2, rookie: true }),
    ];
    const tiers = rankingTiers(rows, base, "rookie", null);
    expect([tiers.get("a"), tiers.get("b")]).toEqual([1, 2]);
  });

  it("ignores Flock in redraft and calculates tiers from the values", () => {
    const rows = ["a", "y", "b", "x", "c", "d"].map((id) => row(id, { flockAverageTier: 1 }));
    const tiers = rankingTiers(rows, base, "redraft", null);
    expect(tiers.get("a")).toBe(1);
    expect(tiers.get("y")).toBe(1);
    expect(tiers.get("c")!).toBeGreaterThan(tiers.get("b")!);
  });
});

describe("expectedPicks", () => {
  it("falls back to the ranking order when there is no ADP list", () => {
    const rows = [row("a"), row("b")];
    const out = expectedPicks(rows, values({ a: 40, b: 80 }), "startup");
    expect(out.fromRanking).toBeTrue();
    expect(out.adp.size).toBe(0);
    expect(out.byPlayer.get("b")!.mean).toBe(1);
    expect(out.byPlayer.get("a")!.mean).toBe(2);
  });

  it("ranks only rookies in a rookie draft", () => {
    const rows = [row("vet"), row("kid", { rookie: true })];
    const out = expectedPicks(rows, values({ vet: 90, kid: 20 }), "rookie");
    expect(out.byPlayer.get("kid")!.mean).toBe(1);
    expect(out.byPlayer.has("vet")).toBeFalse();
  });

  it("places players missing from a real ADP list behind it", () => {
    const rows = [
      ...range(1, 30).map((n) => row(`p${n}`, { adpMean: n, adpStd: 2 })),
      row("missing"),
    ];
    const base = values({
      ...Object.fromEntries(range(1, 30).map((n) => [`p${n}`, 100 - n])),
      missing: 99.5,
    });
    const out = expectedPicks(rows, base, "redraft");
    expect(out.fromRanking).toBeFalse();
    expect(out.byPlayer.get("p5")).toEqual({ mean: 5 });
    expect(out.byPlayer.get("missing")!.mean).toBe(31);
  });
});

describe("Sleeper ADP (REQ-SRC-07)", () => {
  const ids = range(1, 30).map((n) => `p${n}`);
  const base = values(Object.fromEntries(ids.map((id, i) => [id, 100 - i])));

  it("is the expected pick, before any other ADP list", () => {
    const rows = ids.map((id, i) => row(id, { adpMean: i + 1, adpStd: 2, sleeperAdp: 40 - i }));
    rows.push(row("missing", { adpMean: 3 }));
    const withMissing = new Map([...base, ...values({ missing: 99.5 })]);

    const out = expectedPicks(rows, withMissing, "startup");

    expect(out.fromRanking).toBeFalse();
    expect(out.byPlayer.get("p1")!.mean).toBe(40);
    expect(out.byPlayer.get("p30")!.mean).toBe(11);
    expect(out.byPlayer.get("missing")!.mean).toBe(41);
    expect(out.adp.get("p1")).toBe(40);
    expect(out.adp.has("missing")).withContext("his number is from the other list").toBeFalse();
  });

  it("does not change the consensus value", () => {
    const rows = ids.map((id, i) => row(id, { ktcRank: i + 1, fantasyCalcValue: 5000 - i * 50 }));
    const listed = rows.map((r, i) => ({ ...r, sleeperAdp: 30 - i }));
    const aggregator = new ConsensusAggregatorService();
    for (const mode of ["startup", "redraft"] as const) {
      const without = prepareBoard(
        rows,
        { mode, superflex: false },
        { aggregator, myRanking: null },
      );
      const board = prepareBoard(
        listed,
        { mode, superflex: false },
        { aggregator, myRanking: null },
      );
      expect(board.base).toEqual(without.base);
      expect(board.tiers).toEqual(without.tiers);
      expect(board.expected).not.toEqual(without.expected);
    }
  });
});

describe("tier first ranking", () => {
  const rows = [
    row("wr", { position: "WR", flockAverageTier: 1, sleeperRank: 1 }),
    row("rb", { position: "RB", flockAverageTier: 2, sleeperRank: 2 }),
    row("rb2", { position: "RB", flockAverageTier: 2, sleeperRank: 3 }),
  ];
  const board = {
    base: values({ wr: 60, rb: 59, rb2: 58 }),
    expected: new Map(),
    adp: new Map<string, number>(),
    adpFromRanking: false,
    tiers: new Map([
      ["wr", 1],
      ["rb", 2],
      ["rb2", 2],
    ]),
  };
  const rank = (need: Record<string, number>) =>
    sortByRanking(
      rows,
      board.tiers,
      scoreBoard({
        rows,
        board,
        pickedIds: new Set(),
        opponentPicks: null,
        needMultipliers: new Map(Object.entries(need)),
        hazardFactors: {},
        avoidIds: null,
      }),
    ).map((r) => r.playerId);

  it("no bonus lifts a player over a better tier", () => {
    expect(rank({ wr: 0.8, rb: 1.3, rb2: 1 })).toEqual(["wr", "rb", "rb2"]);
  });

  it("REQ-HO-05: with strong habits no player passes a player from a better tier", () => {
    // Each pick takes one player, so the opponents need others to choose from.
    const others = range(1, 30).map((n) => row(`te${n}`, { position: "TE", sleeperRank: 3 + n }));
    const all = [...rows, ...others];
    const habit = (wr: number, rb: number) => {
      const scores = scoreBoard({
        rows: all,
        board: {
          ...board,
          base: new Map([
            ...board.base,
            ...values(Object.fromEntries(others.map((r) => [r.playerId, 20]))),
          ]),
          expected: new Map(all.map((r) => [r.playerId, { mean: 8 }])),
        },
        pickedIds: new Set(),
        opponentPicks: range(2, 10),
        needMultipliers: new Map(),
        hazardFactors: {},
        habitFactors: new Map([
          ["wr", range(2, 10).map(() => wr)],
          ["rb", range(2, 10).map(() => rb)],
        ]),
        avoidIds: null,
      });
      return { scores, order: sortByRanking(rows, board.tiers, scores).map((r) => r.playerId) };
    };
    const wanted = habit(0.67, 1.5);
    // Without tiers he would come first: only he has a much higher cost of waiting.
    expect(wanted.scores.get("rb")!.pAvailAtNext!).toBeLessThan(
      habit(0.67, 1).scores.get("rb")!.pAvailAtNext!,
    );
    expect(wanted.order[0]).toBe("wr");
    expect(habit(1.5, 0.67).order[0]).toBe("wr");
    for (const { waitingBonus: bonus } of wanted.scores.values()) {
      expect(bonus).toBeLessThanOrEqual(0.15);
    }
  });

  it("need reorders inside a tier", () => {
    expect(rank({ rb: 0.9, rb2: 1.1 })).toEqual(["wr", "rb2", "rb"]);
  });
});

describe("scoreBoard", () => {
  // Each pick takes one player, so the opponents need others to choose from.
  const others = range(5, 40).map((n) => `wr${n}`);
  const rows = [
    row("top", { position: "RB" }),
    row("next", { position: "RB" }),
    ...others.map((id) => row(id, { position: "WR" })),
  ];
  const score = (picked: string[]) =>
    scoreBoard({
      rows,
      board: {
        base: values({
          top: 60,
          next: 50,
          ...Object.fromEntries(others.map((id) => [id, 40])),
        }),
        expected: new Map([
          ["top", { mean: 1 }],
          ["next", { mean: 400 }],
          ...others.map((id, i) => [id, { mean: 5 + i }] as const),
        ]),
        adp: new Map(),
        adpFromRanking: false,
        tiers: new Map(),
      },
      pickedIds: new Set(picked),
      opponentPicks: range(5, 10),
      needMultipliers: new Map(),
      hazardFactors: {},
      avoidIds: null,
    });

  it("value 60 now and 50 expected later raises the score by about 8 %", () => {
    expect(score([]).get("top")!.waitingBonus).toBeCloseTo(0.0833, 3);
    expect(score([]).get("top")!.score).toBeCloseTo(65, 1);
    expect(score([]).get("next")!.waitingBonus).toBe(0);
  });

  it("leaves drafted players out of the scarcity calculation", () => {
    // With "next" gone nobody is expected at the position any more.
    expect(score(["next"]).get("top")!.waitingBonus).toBe(0.15);
    expect(score(["next"]).get("next")!.pAvailAtNext).toBeNull();
  });
});

describe("prepareBoard", () => {
  it("gives the same score whatever the player's age is", () => {
    const aggregator = new ConsensusAggregatorService();
    const make = (age: number) =>
      prepareBoard(
        [row("a", { age, ktcRank: 1 }), row("b", { ktcRank: 5 })],
        { mode: "startup", superflex: false },
        {
          aggregator,
          myRanking: null,
        },
      ).base.get("a");
    expect(make(21)).toEqual(make(34));
  });
});
