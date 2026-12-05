import { TestBed } from "@angular/core/testing";
import { provideHttpClient } from "@angular/common/http";
import { provideHttpClientTesting } from "@angular/common/http/testing";
import { patchState } from "@ngrx/signals";
import { unprotected } from "@ngrx/signals/testing";
import { DraftPlayerRow, SleeperDraftPick } from "../../core/models";
import { DraftStore } from "./draft.store";
import { generateExplanation } from "./score-explanation.util";
import {
  MY_RANKINGS_BOARD_KEY_PREFIX,
  MY_RANKINGS_DRAFT_SETTINGS_KEY,
  MyRankingsRepository,
} from "../my-rankings/my-rankings.repository";
import { createBoard, MyRankingBoard } from "../my-rankings/my-rankings.util";

function makeRow(overrides: Partial<DraftPlayerRow> & { playerId: string }): DraftPlayerRow {
  return {
    fullName: `Player ${overrides.playerId}`,
    position: "WR",
    team: "KC",
    age: 25,
    yearsExp: 3,
    rookie: false,
    ktcValue: null,
    ktcRank: null,
    ktcPositionalRank: null,
    overallTier: null,
    positionalTier: null,
    flockAverageTier: null,
    flockAveragePositionalTier: null,
    flockAveragePositionalRank: null,
    averageRank: null,
    flockRookieRank: null,
    flockRookieTier: null,
    sleeperRank: 100,
    combinedTier: null,
    combinedPositionalTier: null,
    adpRank: null,
    adpDelta: null,
    valueGap: null,
    fpAdpRank: null,
    fantasyCalcValue: null,
    fantasyCalcTrend30Day: null,
    adpMean: null,
    adpStd: null,
    byeWeek: null,
    baseValue: null,
    baseValueDivergence: null,
    pAvailAtNext: null,
    tierCliffScore: null,
    weightedCompositeScore: null,
    injuryStatus: null,
    rookieScore: null,
    schemeFit: null,
    dominatorRating: null,
    breakoutAge: null,
    ras: null,
    landingVacatedTargetPct: null,
    ...overrides,
  };
}

const POSITIONS = ["QB", "RB", "WR", "TE"] as const;
const TEAMS = ["KC", "BUF", "CIN", "DET", "SF", "PHI"];

/** Deterministic fixture covering several explanation templates. */
function buildFixtureRows(): DraftPlayerRow[] {
  const rows: DraftPlayerRow[] = [];
  for (let i = 1; i <= 40; i++) {
    const position = POSITIONS[i % 4];
    rows.push(
      makeRow({
        playerId: String(1000 + i),
        position,
        team: TEAMS[i % TEAMS.length],
        age: 21 + (i % 14),
        ktcValue: 10000 - i * 200,
        ktcRank: i,
        averageRank: i + (i % 5) - 2,
        fpAdpRank: i + (i % 3),
        fantasyCalcValue: 9000 - i * 150 + (i % 7) * 40,
        sleeperRank: i,
        flockAverageTier: Math.ceil(i / 6),
        overallTier: Math.ceil(i / 5),
        combinedTier: Math.ceil(i / 6) + Math.ceil(i / 5),
        adpMean: i + (i % 4 === 0 ? 6 : 0),
        adpStd: 3,
        adpDelta: i % 4 === 0 ? 4 : i % 6 === 0 ? -2 : 0.5,
        byeWeek: 5 + (i % 8),
        injuryStatus: i === 7 ? "Questionable" : null,
      }),
    );
  }
  return rows;
}

const FIXTURE_PICKS: SleeperDraftPick[] = [1, 2, 3, 4, 5].map(
  (n) =>
    ({
      pick_no: n,
      round: 1,
      roster_id: n,
      player_id: String(1000 + n * 4),
      picked_by: "",
      draft_slot: n,
      draft_id: "d1",
      is_keeper: null,
      metadata: {},
    }) as unknown as SleeperDraftPick,
);

/**
 * Captured from the store with the fixture above (originally pre-refactor;
 * re-captured after the cross-positional BaseValue + WCS limits change).
 */
const GOLDEN_EXPLANATIONS: [string, string][] = [
  ["1001", "🌱 Young (22): rising side of the RB curve"],
  ["1002", "🌱 Young (23): rising side of the WR curve"],
  [
    "1003",
    "🌱 Young (24): rising side of the TE curve • 💪 Win-now asset: prime age (24) and top-tier value",
  ],
  [
    "1004",
    "🔥 Falling: ADP 10, here at pick 6 • 📉 QB run: 5 of last 6 picks • 🌱 Young (25): rising side of the QB curve",
  ],
  ["1005", "💪 Win-now asset: prime age (26) and top-tier value"],
  ["1006", "💪 Win-now asset: prime age (27) and top-tier value"],
  ["1007", "🏥 Questionable • 💪 Win-now asset: prime age (28) and top-tier value"],
  [
    "1008",
    "🔥 Falling: ADP 14, here at pick 6 • 📉 QB run: 5 of last 6 picks • 💪 Win-now asset: prime age (29) and top-tier value",
  ],
  ["1009", "📉 Age risk (30): RB value drops sharply from here"],
  ["1010", "📉 Age risk (31): WR value drops sharply from here"],
  ["1011", "📉 Age risk (32): TE value drops sharply from here"],
  ["1012", "🔥 Falling: ADP 18, here at pick 6 • 📉 QB run: 5 of last 6 picks"],
  ["1013", "📉 Age risk (34): RB value drops sharply from here"],
  ["1014", "🌱 Young (21): rising side of the WR curve"],
  ["1015", "🌱 Young (22): rising side of the TE curve"],
  [
    "1016",
    "🔥 Falling: ADP 22, here at pick 6 • 📉 QB run: 5 of last 6 picks • 🌱 Young (23): rising side of the QB curve",
  ],
  [
    "1017",
    "🌱 Young (24): rising side of the RB curve • 💪 Win-now asset: prime age (24) and top-tier value",
  ],
  [
    "1018",
    "🌱 Young (25): rising side of the WR curve • 💪 Win-now asset: prime age (25) and top-tier value",
  ],
  ["1019", "💪 Win-now asset: prime age (26) and top-tier value"],
  [
    "1020",
    "🔥 Falling: ADP 26, here at pick 6 • 📉 QB run: 5 of last 6 picks • 💪 Win-now asset: prime age (27) and top-tier value",
  ],
  [
    "1021",
    "📉 Age risk (28): RB value drops sharply from here • 💪 Win-now asset: prime age (28) and top-tier value",
  ],
  ["1022", "💪 Win-now asset: prime age (29) and top-tier value"],
  ["1024", "🔥 Falling: ADP 30, here at pick 6 • 📉 QB run: 5 of last 6 picks"],
  ["1025", "📉 Age risk (32): RB value drops sharply from here"],
  ["1026", "📉 Age risk (33): WR value drops sharply from here"],
  ["1027", "📉 Age risk (34): TE value drops sharply from here"],
  [
    "1028",
    "🔥 Falling: ADP 34, here at pick 6 • 📉 QB run: 5 of last 6 picks • 🌱 Young (21): rising side of the QB curve",
  ],
  ["1029", "🌱 Young (22): rising side of the RB curve"],
  ["1030", "🌱 Young (23): rising side of the WR curve"],
  [
    "1031",
    "🌱 Young (24): rising side of the TE curve • 💪 Win-now asset: prime age (24) and top-tier value",
  ],
  [
    "1032",
    "🔥 Falling: ADP 38, here at pick 6 • 📉 QB run: 5 of last 6 picks • 🌱 Young (25): rising side of the QB curve",
  ],
  ["1033", "💪 Win-now asset: prime age (26) and top-tier value"],
  ["1034", "💪 Win-now asset: prime age (27) and top-tier value"],
  ["1035", "💪 Win-now asset: prime age (28) and top-tier value"],
  [
    "1036",
    "🔥 Falling: ADP 42, here at pick 6 • 📉 QB run: 5 of last 6 picks • 💪 Win-now asset: prime age (29) and top-tier value",
  ],
  ["1037", "📉 Age risk (30): RB value drops sharply from here"],
  ["1038", "📉 Age risk (31): WR value drops sharply from here"],
  ["1039", "📉 Age risk (32): TE value drops sharply from here"],
  ["1040", "🔥 Falling: ADP 46, here at pick 6 • 📉 QB run: 5 of last 6 picks"],
];

describe("DraftStore wcsExplanationByPlayer (wcsSignalsByPlayer refactor regression)", () => {
  let store: InstanceType<typeof DraftStore>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), DraftStore],
    });
    store = TestBed.inject(DraftStore);
    patchState(unprotected(store), { rows: buildFixtureRows(), picks: FIXTURE_PICKS });
  });

  it("produces the same explanations as before the refactor", () => {
    expect([...store.wcsExplanationByPlayer().entries()]).toEqual(GOLDEN_EXPLANATIONS);
  });

  it("derives every explanation from wcsSignalsByPlayer via generateExplanation", () => {
    const signals = store.wcsSignalsByPlayer();
    const explanations = store.wcsExplanationByPlayer();
    expect(signals.size).toBe(40);
    for (const [playerId, explanation] of explanations) {
      expect(generateExplanation(signals.get(playerId)!)).toBe(explanation);
    }
  });
});

describe("DraftStore My Rankings integration (REQ-MR-11 to REQ-MR-15)", () => {
  const settingsKey = MY_RANKINGS_DRAFT_SETTINGS_KEY;
  const boardKey = `${MY_RANKINGS_BOARD_KEY_PREFIX}startup-1qb`;

  /** Snapshot of everything the toggle may touch. */
  function snapshot(store: InstanceType<typeof DraftStore>) {
    return {
      base: [...store.baseValueByPlayer().entries()],
      wcs: [...store.weightedCompositeByPlayer().entries()],
      tiers: [...store.boardTierByPlayer().entries()],
      recs: store.recommendations().map((r) => r.playerId),
    };
  }

  function createStore(): InstanceType<typeof DraftStore> {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), DraftStore],
    });
    const store = TestBed.inject(DraftStore);
    patchState(unprotected(store), { rows: buildFixtureRows(), picks: FIXTURE_PICKS });
    return store;
  }

  /** My board: fixture consensus order reversed, two tiers, the top consensus player avoided. */
  function myBoard(): MyRankingBoard {
    const rows = buildFixtureRows().reverse();
    const board = createBoard({ mode: "startup", superflex: false }, rows);
    return {
      ...board,
      tierBreaks: [10],
      entries: board.entries.map((e) => (e.playerId === "1001" ? { ...e, avoid: true } : e)),
    };
  }

  beforeEach(() => {
    localStorage.removeItem(settingsKey);
    localStorage.removeItem(boardKey);
  });
  afterEach(() => {
    localStorage.removeItem(settingsKey);
    localStorage.removeItem(boardKey);
  });

  it("is identical to the baseline while the toggle is off, even with a saved board", () => {
    const baseline = snapshot(createStore());
    TestBed.resetTestingModule();

    const store = createStore();
    TestBed.inject(MyRankingsRepository).saveBoard(myBoard());
    expect(store.myRanking()).toBeNull();
    expect(snapshot(store)).toEqual(baseline);
  });

  it("is identical to the baseline when the toggle is on but no board exists", () => {
    const baseline = snapshot(createStore());
    TestBed.resetTestingModule();

    const store = createStore();
    TestBed.inject(MyRankingsRepository).setDraftSettings({ useInDraft: true });
    expect(store.myRanking()).toBeNull();
    expect(snapshot(store)).toEqual(baseline);
  });

  it("blends My Rank, uses my tiers and de-prioritises avoid players when on", () => {
    const store = createStore();
    const baseline = snapshot(store);
    const repo = TestBed.inject(MyRankingsRepository);
    repo.saveBoard(myBoard());
    repo.setDraftSettings({ useInDraft: true, weightPct: 100 });

    expect(store.myRanking()).not.toBeNull();
    const base = store.baseValueByPlayer();
    // 100 % My Rank: my #1 (1040) is now the best player.
    expect(base.get("1040")!.baseValue).toBeCloseTo(100, 6);
    expect(base.get("1040")!.baseValue!).toBeGreaterThan(base.get("1001")!.baseValue!);

    const baseWcs = new Map(baseline.wcs);
    const wcs = store.weightedCompositeByPlayer();
    expect(wcs.get("1001")!).toBeLessThan(baseWcs.get("1001")!);

    // Board tiers follow my tiers (2 tiers on my board → at most 2 board tiers).
    const baselineTierCount = new Set(baseline.tiers.map(([, t]) => t.tier)).size;
    const tierNumbers = [...store.boardTierByPlayer().values()].map((t) => t.tier);
    expect(baselineTierCount).toBeGreaterThan(2);
    expect(Math.max(...tierNumbers)).toBeLessThanOrEqual(2);

    // Weight 0 % → BaseValue back to consensus (avoid still applies to WCS).
    repo.setDraftSettings({ weightPct: 0 });
    expect([...store.baseValueByPlayer().entries()]).toEqual(baseline.base);
  });
});
