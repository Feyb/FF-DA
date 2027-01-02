import { signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { patchState } from "@ngrx/signals";
import { unprotected } from "@ngrx/signals/testing";
import { of } from "rxjs";
import { CfbdService } from "../../core/adapters/cfbd/cfbd.service";
import { NflverseService } from "../../core/adapters/nflverse/nflverse.service";
import { SleeperService } from "../../core/adapters/sleeper/sleeper.service";
import { DraftPlayerRow, League, SleeperDraft, SleeperDraftPick } from "../../core/models";
import { DraftMcService } from "../../core/services/draft-mc.service";
import { PlayerNormalizationService } from "../../core/services/player-normalization.service";
import { AppStore } from "../../core/state/app.store";
import { MockDraftStore } from "../mock-draft/mock-draft.store";
import { buildMockPool } from "../mock-draft/mock-draft.testing";
import { DraftMode } from "./config/mode-weights";
import { DraftStore } from "./draft.store";
import type { LikelyPicks } from "./utils/likely-picks.util";

const TEAMS = 8;
const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8];
const SLOT = 2;
const POSITIONS = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "BN"];

/** A rookie mock has no rosters, so it ranks like a live draft without teams to compare with. */
const hasTeams = (mode: DraftMode): boolean => mode !== "rookie";

const league = (mode: DraftMode): League =>
  ({
    league_id: "L",
    season: "2026",
    settings: { type: mode === "redraft" ? 0 : 2 },
    scoring_settings: { rec: 0.5 },
    roster_positions: hasTeams(mode) ? POSITIONS : [],
  }) as unknown as League;

const roundsOf = (mode: DraftMode): number => (mode === "rookie" ? 3 : 7);

/** 90 players; market sources and Flock tiers disagree a little, as in real life. */
function pool(): DraftPlayerRow[] {
  return buildMockPool(90).map((r, i) => ({
    ...r,
    averageRank: i + 1 + ((i * 7) % 5),
    fantasyCalcValue: 10000 - i * 100 + ((i * 37) % 9) * 60,
    adpMean: i + 1 + ((i * 3) % 7),
    adpStd: 3,
    flockAverageTier: 1 + Math.floor(i / 9) + (i % 11 === 4 ? 1 : 0),
    flockRookieTier: r.rookie ? 1 + Math.floor(i / 20) : null,
    age: 21 + (i % 12),
  }));
}

describe("draft ranking over a whole draft", () => {
  let rows: DraftPlayerRow[];
  let nflData: ReadonlyMap<string, unknown>;
  let simulate: jasmine.Spy;
  let sleeperPicks: SleeperDraftPick[];

  function setup(mode: DraftMode) {
    TestBed.resetTestingModule();
    const nfl$ = of(nflData);
    simulate = jasmine.createSpy("runSimulation").and.returnValue(of({ confidence: [] }));
    const draft: SleeperDraft = {
      draft_id: "D",
      league_id: "L",
      type: mode === "rookie" ? "linear" : "snake",
      status: "drafting",
      settings: {
        teams: TEAMS,
        rounds: roundsOf(mode),
        player_type: mode === "rookie" ? 1 : 0,
      },
      draft_order: { me: SLOT },
      slot_to_roster_id: Object.fromEntries(SLOTS.map((n) => [n, n])),
    };
    TestBed.configureTestingModule({
      providers: [
        DraftStore,
        MockDraftStore,
        {
          provide: AppStore,
          useValue: { selectedLeague: signal(league(mode)), user: signal({ user_id: "me" }) },
        },
        { provide: DraftMcService, useValue: { runSimulation: simulate } },
        {
          provide: PlayerNormalizationService,
          useValue: { buildPlayerRows: () => Promise.resolve(rows) },
        },
        {
          provide: SleeperService,
          useValue: {
            getTrendingPlayers: () => of([]),
            getAllPlayers: () => of({}),
            getLeagueRosters: () =>
              of(
                hasTeams(mode)
                  ? SLOTS.map((n) => ({ roster_id: n, owner_id: n === SLOT ? "me" : `u${n}` }))
                  : [],
              ),
            getLeagueUsers: () => of([]),
            getLeagueDrafts: () => of([draft]),
            getDraft: () => of(draft),
            getDraftPicks: () => of(sleeperPicks),
            getTradedDraftPicks: () => of([]),
          },
        },
        {
          provide: NflverseService,
          useValue: {
            playerStats$: nfl$,
            pfrAdvStats$: nfl$,
            ngsStats$: nfl$,
            ffOpportunity$: nfl$,
            draftPicks$: nfl$,
          },
        },
        { provide: CfbdService, useValue: { rookieMetricsByName$: of(new Map()) } },
      ],
    });
    return { real: TestBed.inject(DraftStore), mock: TestBed.inject(MockDraftStore) };
  }

  const order = (store: InstanceType<typeof DraftStore>) =>
    store.rankedAvailable().map((r) => r.playerId);

  async function mirror(s: ReturnType<typeof setup>): Promise<void> {
    sleeperPicks = s.mock.picks().map(
      (p) =>
        ({
          pick_no: p.pickNo,
          round: p.round,
          draft_slot: p.rosterId,
          roster_id: p.rosterId,
          player_id: p.playerId,
          picked_by: p.isUser ? "me" : `u${p.rosterId}`,
        }) as unknown as SleeperDraftPick,
    );
    await s.real.refreshNow();
  }

  beforeEach(() => {
    localStorage.clear();
    rows = pool();
    nflData = new Map();
    sleeperPicks = [];
  });
  afterEach(() => localStorage.clear());

  for (const mode of ["startup", "rookie", "redraft"] as const) {
    it(`ranks like the mock draft and never puts a worse tier first (${mode})`, async () => {
      const s = setup(mode);
      const rounds = roundsOf(mode);
      s.mock.updateSettings({
        teams: TEAMS,
        rounds,
        userSlot: SLOT,
        speed: "instant",
        mode,
      });
      await s.real.selectDraft("D");
      expect(s.real.draftMode()).toBe(mode);
      await s.mock.start(11);

      let turns = 0;
      while (s.mock.phase() === "drafting") {
        await mirror(s);
        expect(s.real.isUserOnClock()).toBeTrue();
        const tiers = s.real.preparedBoard().tiers;
        // A rookie draft lists only rookies; the real board keeps veterans until filtered.
        const real = order(s.real).filter((id) => s.mock.rows().some((r) => r.playerId === id));
        const mock = s.mock.rankedAvailable().map((r) => r.playerId);
        expect(real).withContext(`turn ${turns}`).toEqual(mock);
        const sequence = mock.map((id) => tiers.get(id)!);
        expect(sequence).toEqual([...sequence].sort((a, b) => a - b));
        s.mock.draftPlayer(mock[0]);
        turns++;
      }
      expect(turns).toBe(rounds);
    });
  }

  for (const mode of ["startup", "redraft"] as const) {
    it(`REQ-MD-11, REQ-MD-30, REQ-MD-31: opponents, likely picks and odds are those of a live draft (${mode})`, async () => {
      const s = setup(mode);
      s.mock.updateSettings({
        teams: TEAMS,
        rounds: roundsOf(mode),
        userSlot: SLOT,
        speed: "instant",
        mode,
      });
      await s.real.selectDraft("D");
      await s.mock.start(11);
      while (s.mock.phase() === "drafting") s.mock.draftPlayer(s.mock.availableRows()[0].playerId);
      const all = s.mock.picks();

      for (const made of [0, 2, 9, 20, 37, 50]) {
        patchState(unprotected(s.mock), { picks: all.slice(0, made), phase: "drafting" });
        await mirror(s);
        const [live] = s.real.likelyPicks();
        expect(live.slot).toBe(s.mock.onClockSlot()!);
        // The league mates of the mock are not loaded here.
        const nameless = (picks: LikelyPicks[]) =>
          picks.map((pick) => ({ ...pick, managerId: null, draftCount: null }));
        expect(nameless(s.mock.likelyPicks())).toEqual(nameless(s.real.likelyPicks()));
        expect(s.mock.rankedAvailable().map((r) => r.playerId)).toEqual(order(s.real));
        expect(s.mock.enrichedRows()).toEqual(s.real.enrichedRows());
        const chances = s.mock.chancesOnClock();
        for (const { playerId, chance } of live.players) {
          expect(chances.get(playerId)).withContext(`after ${made} picks`).toBeCloseTo(chance, 9);
        }
      }
    });
  }

  it("numbers the available players from 1, whatever their score", async () => {
    const { real } = setup("startup");
    await real.selectDraft("D");
    const places = real.rankingPlaceByPlayer();
    expect(order(real).map((id) => places.get(id))).toEqual(rows.map((_, i) => i + 1));
  });

  it("age and NFL data do not change the order or the score", async () => {
    const run = async () => {
      const { real } = setup("startup");
      await real.selectDraft("D");
      return { ids: order(real), scores: [...real.weightedCompositeByPlayer().entries()] };
    };
    const before = await run();
    rows = rows.map((r) => ({ ...r, age: 35 }));
    nflData = new Map(
      rows.map((r) => [r.playerId, { round: 1, wopr: 0.9, adot: 12, cpoe: 9, target_share: 0.4 }]),
    );
    expect(await run()).toEqual(before);
  });

  it("simulates the opponents' picks while the user is on the clock", async () => {
    const s = setup("startup");
    sleeperPicks = [
      { pick_no: 1, round: 1, draft_slot: 1, roster_id: 1, player_id: "p1" } as SleeperDraftPick,
    ];
    await s.real.selectDraft("D");
    patchState(unprotected(s.real), { selectedDetailPlayerId: "p5" });
    expect(s.real.isUserOnClock()).toBeTrue();
    TestBed.tick();
    await new Promise((resolve) => setTimeout(resolve, 200));
    // Eight teams, snake, slot 2: next own pick is number 15.
    expect(simulate.calls.mostRecent().args[0].pickNumbers).toEqual([
      3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14,
    ]);
    expect(simulate.calls.mostRecent().args[0].targetPlayerIds).toContain("p5");
  });
});
