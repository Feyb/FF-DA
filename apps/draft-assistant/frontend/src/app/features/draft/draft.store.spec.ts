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
    fpDetails: null,
    fantasyCalcValue: null,
    fantasyCalcTrend30Day: null,
    adpMean: null,
    adpStd: null,
    sleeperAdp: null,
    byeWeek: null,
    baseValue: null,
    baseValueDivergence: null,
    pAvailAtNext: null,
    waitingBonus: null,
    rankingTier: null,
    weightedCompositeScore: null,
    injuryStatus: null,
    rookieScore: null,
    schemeFit: null,
    dominatorRating: null,
    breakoutAge: null,
    ras: null,
    ...overrides,
  };
}

const POSITIONS = ["QB", "RB", "WR", "TE"] as const;
const TEAMS = ["KC", "BUF", "CIN", "DET", "SF", "PHI"];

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

describe("DraftStore explanations", () => {
  let store: InstanceType<typeof DraftStore>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), DraftStore],
    });
    store = TestBed.inject(DraftStore);
    patchState(unprotected(store), { rows: buildFixtureRows(), picks: FIXTURE_PICKS });
  });

  it("names the reasons for the ranking first and facts after Info", () => {
    const text = store.wcsExplanationByPlayer();
    // Pick 6 is next: ranked first, still there, the only TE in the best tier.
    expect(text.get("1003")).toBe(
      "🔥 Falling: usually drafted around pick 3, now pick 6 • ⚠️ Last TE in Tier 1 • ℹ️ Info: 🌱 Young (24): rising side of the TE curve",
    );
    // All five picks were QBs.
    expect(text.get("1024")).toBe("📉 QB run: 5 of last 6 picks • ⚠️ Last QB in Tier 4");
    expect(text.get("1007")).toContain("ℹ️ Info: 🏥 Questionable");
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

describe("DraftStore likely picks", () => {
  it("REQ-LP-01: a taken player has no chance, and the others share 100 %", () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), DraftStore],
    });
    const store = TestBed.inject(DraftStore);
    const takenIds = FIXTURE_PICKS.map((pick) => pick.player_id);
    const rows = buildFixtureRows();
    patchState(unprotected(store), {
      // The 5 most likely players are all who are left.
      rows: [
        ...rows.filter((row) => takenIds.includes(row.playerId)),
        ...rows.filter((row) => !takenIds.includes(row.playerId)).slice(0, 5),
      ],
      drafts: [
        { draft_id: "d1", league_id: "", type: "snake", settings: { teams: 12, rounds: 15 } },
      ],
      selectedDraftId: "d1",
      picks: FIXTURE_PICKS,
    });
    const [onClock] = store.likelyPicks();
    const ids = onClock.players.map((player) => player.playerId);

    expect(onClock.pickNo).toBe(takenIds.length + 1);
    expect(ids.length).toBe(5);
    expect(ids.filter((id) => takenIds.includes(id))).toEqual([]);
    expect(onClock.players.reduce((sum, { chance }) => sum + chance, 0)).toBeCloseTo(1, 9);
  });
});

describe("DraftStore My Rankings integration (REQ-MR-11 to REQ-MR-15)", () => {
  const settingsKey = MY_RANKINGS_DRAFT_SETTINGS_KEY;
  const boardKey = `${MY_RANKINGS_BOARD_KEY_PREFIX}startup-1qb`;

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

describe("DraftStore managers (REQ-HIST-01)", () => {
  function managersOf(rosterOwnerIds: Record<number, string>) {
    TestBed.configureTestingModule({
      providers: [DraftStore, provideHttpClient(), provideHttpClientTesting()],
    });
    const store = TestBed.inject(DraftStore);
    patchState(unprotected(store), {
      drafts: [
        {
          draft_id: "d1",
          league_id: "",
          draft_order: { ann: 1, ben: 2 },
          slot_to_roster_id: { 1: 7, 2: 8 },
        },
      ],
      selectedDraftId: "d1",
      rosterOwnerIds,
    });
    return { ids: store.managerIds(), byRoster: [...store.managerIdByRoster()] };
  }

  it("come from the draft order when the draft has no league", () => {
    expect(managersOf({})).toEqual({
      ids: ["ann", "ben"],
      byRoster: [
        [7, "ann"],
        [8, "ben"],
      ],
    });
  });

  it("follow the league when a roster has changed hands", () => {
    expect(managersOf({ 8: "cem" }).byRoster).toEqual([
      [7, "ann"],
      [8, "cem"],
    ]);
  });
});
