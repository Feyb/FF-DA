/// <reference types="jasmine" />

import { TestBed } from "@angular/core/testing";
import { signal } from "@angular/core";
import { NEVER, type Observable, of, throwError } from "rxjs";
import { PlayerNormalizationService } from "../../core/services/player-normalization.service";
import { NflverseService } from "../../core/adapters/nflverse/nflverse.service";
import { CfbdService } from "../../core/adapters/cfbd/cfbd.service";
import { FantasyCalcService } from "../../core/adapters/fantasycalc/fantasycalc.service";
import { StorageService } from "../../core/services/storage.service";
import { SleeperService } from "../../core/adapters/sleeper/sleeper.service";
import { DraftHistoryStore } from "../../core/services/draft-history/draft-history.store";
import type { HistoryDraft } from "../../core/services/draft-history/draft-history.util";
import type { League, LeagueRoster, LeagueUser } from "../../core/models";
import { AppStore } from "../../core/state/app.store";
import { MOCK_SETTINGS_STORAGE_KEY, MockDraftStore } from "./mock-draft.store";
import { buildMockPool, earlyQbDraft } from "./mock-draft.testing";

const SETTINGS = {
  teams: 8,
  rounds: 4,
  userSlot: 3,
  speed: "instant",
  mode: "startup",
} as const;

describe("MockDraftStore", () => {
  let store: InstanceType<typeof MockDraftStore>;
  let buildPlayerRows: jasmine.Spy;
  const saved = new Map<string, unknown>();
  let rosters$: Observable<LeagueRoster[]>;
  const history = {
    draftsByManager: signal(new Map<string, HistoryDraft[]>()),
    ownLeagueIds: signal<string[]>([]),
    load: jasmine.createSpy("load"),
  };

  beforeEach(() => {
    saved.clear();
    history.draftsByManager.set(new Map());
    history.load.calls.reset();
    // The user owns roster 1.
    rosters$ = of(
      Array.from({ length: 8 }, (_, i) => ({
        roster_id: i + 1,
        owner_id: `m${i + 1}`,
      })) as LeagueRoster[],
    );
    buildPlayerRows = jasmine
      .createSpy("buildPlayerRows")
      .and.callFake(async () => buildMockPool(120));
    const emptyMap$ = of(new Map());
    TestBed.configureTestingModule({
      providers: [
        MockDraftStore,
        { provide: PlayerNormalizationService, useValue: { buildPlayerRows } },
        {
          provide: NflverseService,
          useValue: {
            playerStats$: emptyMap$,
            pfrAdvStats$: emptyMap$,
            ngsStats$: emptyMap$,
            ffOpportunity$: emptyMap$,
            draftPicks$: emptyMap$,
          },
        },
        {
          provide: SleeperService,
          useValue: {
            getLeaguesByUserId: () => of([]),
            getLeagueRosters: () => rosters$,
            getLeagueUsers: () =>
              of(
                Array.from({ length: 8 }, (_, i) => ({
                  user_id: `m${i + 1}`,
                  display_name: `Mate ${i + 1}`,
                })) as LeagueUser[],
              ),
          },
        },
        { provide: FantasyCalcService, useValue: { getValues: () => of([]) } },
        { provide: DraftHistoryStore, useValue: history },
        { provide: CfbdService, useValue: { rookieMetricsByName$: emptyMap$ } },
        {
          provide: StorageService,
          useValue: {
            getItem: (k: string) => saved.get(k) ?? null,
            setItem: (k: string, v: unknown) => saved.set(k, v),
            getRawItem: () => null,
            setRawItem: () => undefined,
            removeItem: () => undefined,
          },
        },
      ],
    });
    store = TestBed.inject(MockDraftStore);
    TestBed.tick();
    store.updateSettings(SETTINGS);
  });

  it("REQ-MD-05: remembers only the speed and the league mate switch", () => {
    expect(saved.get(MOCK_SETTINGS_STORAGE_KEY)).toEqual({
      speed: "instant",
      likeLeagueMates: true,
    });
  });

  it("runs CPU picks until the user's slot and recommends players", async () => {
    await store.start(123);
    expect(store.phase()).toBe("drafting");
    expect(store.picks().length).toBe(2);
    expect(store.isUserTurn()).toBeTrue();
    expect(store.recommendations().length).toBeGreaterThan(0);
    expect(store.recommendations()[0].explanation).toEqual(jasmine.any(String));
    expect(store.playerList()[0].wcs).not.toBeNull();
  });

  it("is deterministic for a seed and completes the draft", async () => {
    const draftAll = async (): Promise<string[]> => {
      await store.start(77);
      while (store.phase() === "drafting") {
        store.draftPlayer(store.recommendations()[0].row.playerId);
      }
      return store.picks().map((p) => p.playerId);
    };
    const first = await draftAll();
    const second = await draftAll();
    expect(first).toEqual(second);
    expect(first.length).toBe(32);
    expect(new Set(first).size).toBe(32);
    expect(store.phase()).toBe("complete");
    expect(store.grades().length).toBe(8);
    expect(store.userRosterByPosition().reduce((n, g) => n + g.rows.length, 0)).toBe(4);
    expect(buildPlayerRows).toHaveBeenCalledTimes(1);
  });

  it("REQ-SRC-07: shows ADP from the list the odds use, never from another one", async () => {
    const pool = buildMockPool(120).map((row, i) => ({
      ...row,
      adpMean: 500 + i,
      sleeperAdp: row.playerId === "p60" ? null : i + 1,
    }));
    buildPlayerRows.and.callFake(async () => pool);
    await store.start(1);
    const adpOf = (id: string) => store.playerList().find((r) => r.row.playerId === id)!.adp;
    expect(adpOf("p50")).toBe(50);
    expect(adpOf("p60")).toBeNull();
    const [first] = store.recommendations();
    expect(first.adp).toBe(first.row.sleeperAdp);
  });

  it("undo removes the user's pick and later CPU picks", async () => {
    await store.start(5);
    const before = store.picks().length;
    store.draftPlayer(store.recommendations()[0].row.playerId);
    expect(store.picks().length).toBeGreaterThan(before + 1);
    store.undo();
    expect(store.picks().length).toBe(before);
    expect(store.isUserTurn()).toBeTrue();
  });

  it("ignores draft attempts when it's not the user's turn and restarts", async () => {
    await store.start(5);
    const id = store.recommendations()[0].row.playerId;
    store.draftPlayer(id);
    const n = store.picks().length;
    store.draftPlayer(id);
    expect(store.picks().length).toBe(n);
    store.restart();
    expect(store.phase()).toBe("setup");
    expect(store.picks().length).toBe(0);
  });

  it("uses linear order in rookie mode", async () => {
    store.updateSettings({ mode: "rookie", rounds: 2 });
    await store.start(1);
    expect(store.draft().type).toBe("linear");
    expect(store.rows().every((r) => r.rookie)).toBeTrue();
  });

  it("surfaces load errors and returns to setup", async () => {
    buildPlayerRows.and.callFake(async () => {
      throw new Error("boom");
    });
    await store.start(1);
    expect(store.phase()).toBe("setup");
    expect(store.error()).toContain("boom");
  });

  describe("with a draft situation", () => {
    /** Slots 1 to 8 belong to the rosters 11 to 18. The user is roster 13 in slot 3. */
    const draft = {
      type: "snake",
      slot_to_roster_id: Object.fromEntries(
        Array.from({ length: 8 }, (_, i) => [String(i + 1), 11 + i]),
      ),
    };
    const trade = (round: number, from: number, to: number) => ({
      season: "2027",
      round,
      roster_id: from,
      previous_owner_id: from,
      owner_id: to,
    });
    const keeper = (player_id: string, pick_no: number, roster_id: number) => ({
      player_id,
      pick_no,
      roster_id,
      round: Math.ceil(pick_no / 8),
      is_keeper: true,
    });
    const team = (rosterId: number) => store.teamRosters().find((t) => t.rosterId === rosterId)!;
    const pickNumbers = (rosterId: number) => team(rosterId).players.map((p) => p.pick.pickNo);
    /** Returns the numbers of the picks that the user was on the clock for. */
    const draftToTheEnd = (): number[] => {
      const turns: number[] = [];
      while (store.phase() === "drafting") {
        turns.push(store.currentPickNo());
        store.draftPlayer(store.recommendations()[0].row.playerId);
      }
      return turns;
    };

    it("REQ-MD-23: the user picks for an acquired pick and is skipped for one traded away", async () => {
      store.setSituation({ draft, tradedPicks: [trade(1, 11, 13), trade(2, 13, 15)] });
      await store.start(1);
      expect(store.currentPickNo()).toBe(1);
      expect(store.userNextPickNumber()).toBe(3);
      expect(draftToTheEnd()).toEqual([1, 3, 19, 30]);
      expect(pickNumbers(13)).toEqual([1, 3, 19, 30]);
      expect(pickNumbers(11)).toEqual([16, 17, 32]);
      expect(pickNumbers(15)).toEqual([5, 12, 14, 21, 28]);
      expect(store.userRosterByPosition().flatMap((g) => g.rows).length).toBe(4);
    });

    it("REQ-MD-17: a traded pick stays in its column and names the new owner", async () => {
      store.setSituation({ draft, tradedPicks: [trade(1, 11, 13), trade(2, 13, 15)] });
      await store.start(1);
      draftToTheEnd();
      const [first, second] = store.boardGrid();
      expect(first[0]).toEqual(jasmine.objectContaining({ pickNo: 1, isUser: true }));
      expect(first[0].tradedTo).toBe("You");
      expect(first[0].pick?.pickNo).toBe(1);
      expect(second[2]).toEqual(jasmine.objectContaining({ pickNo: 14, isUser: false }));
      expect(second[2].tradedTo).toBe("CPU 5");
      expect(first[1].tradedTo).toBeNull();
    });

    it("REQ-MD-23: keepers are gone and the picks they cost are skipped", async () => {
      store.setSituation({ draft, keepers: [keeper("p1", 2, 12), keeper("p2", 14, 13)] });
      await store.start(1);
      expect(store.currentPickNo()).toBe(3);
      expect(store.userNextPickNumber()).toBe(19);
      expect(store.playerList().some((r) => ["p1", "p2"].includes(r.row.playerId))).toBeFalse();
      expect(draftToTheEnd()).toEqual([3, 19, 30]);
      expect(store.picks().length).toBe(32);
      expect(new Set(store.picks().map((p) => p.playerId)).size).toBe(32);
      expect([...pickNumbers(13)].sort((a, b) => a - b)).toEqual([3, 14, 19, 30]);
      expect(store.boardGrid()[1][2].pick?.playerId).toBe("p2");
    });

    it("REQ-MD-18: a keeper in the last pick ends the draft one pick earlier", async () => {
      store.setSituation({ draft, keepers: [keeper("p1", 32, 11)] });
      await store.start(1);
      draftToTheEnd();
      expect(store.phase()).toBe("complete");
      expect(store.picks().length).toBe(32);
    });

    it("REQ-MD-16: undo keeps the keepers and gives the same draft again", async () => {
      store.setSituation({
        draft,
        tradedPicks: [trade(4, 13, 11)],
        keepers: [keeper("p2", 14, 13)],
      });
      await store.start(1);
      const turns = draftToTheEnd();
      expect(turns).toEqual([3, 19]);
      const drafted = store.picks().map((p) => p.playerId);
      store.undo();
      expect(store.currentPickNo()).toBe(19);
      expect(store.picks().filter((p) => p.isKeeper).length).toBe(1);
      draftToTheEnd();
      expect(store.picks().map((p) => p.playerId)).toEqual(drafted);
      store.undo();
      store.undo();
      store.undo();
      expect(store.currentPickNo()).toBe(3);
    });

    it("REQ-MD-19: the grade counts acquired picks for the new owner", async () => {
      store.setSituation({ draft, tradedPicks: [1, 2, 3, 4].map((r) => trade(r, 11, 13)) });
      await store.start(1);
      draftToTheEnd();
      const grades = new Map(store.grades().map((g) => [g.name, g]));
      expect(grades.size).toBe(8);
      expect(grades.get("CPU 1")!.value).toBe(0);
      expect(grades.get("You")!.value).toBeGreaterThan(grades.get("CPU 2")!.value);
      expect(grades.get("You")!.isUser).toBeTrue();
    });

    it("REQ-MD-23: the chosen team decides the seat, and a player kept from outside the pool has a name", async () => {
      store.updateSettings({ mode: "rookie", rounds: 2 });
      store.setSituation({ draft, userRosterId: 15, keepers: [keeper("p2", 1, 11)] });
      await store.start(1);
      expect(store.rows().some((r) => r.playerId === "p2")).toBeFalse();
      expect(team(11).players[0].row?.fullName).toBe("Player 2");
      expect(store.currentPickNo()).toBe(5);
      expect(team(15).name).toBe("You");
    });

    it("REQ-MD-23: a draft keeps the situation that it started with", async () => {
      store.setSituation({ draft, userRosterId: 15 });
      await store.start(1);
      store.setSituation(null);
      expect(store.currentPickNo()).toBe(5);
      expect(store.isUserTurn()).toBeTrue();
      expect(draftToTheEnd()).toEqual([5, 12, 21, 28]);
      store.restart();
      await store.start(1);
      expect(store.currentPickNo()).toBe(3);
    });

    it("REQ-MD-23: another league ends the situation", async () => {
      store.setSituation({ draft, userRosterId: 15 });
      store.setLeague(null);
      store.updateSettings(SETTINGS);
      await store.start(1);
      expect(store.currentPickNo()).toBe(3);
    });
  });

  describe("like my league mates", () => {
    const league = { league_id: "league1", previous_league_id: null } as League;
    const selectLeague = () => {
      // A running draft would keep its league.
      store.restart();
      const app = TestBed.inject(AppStore);
      app.setUser({ user_id: "m1", username: "me", display_name: "Me", avatar: null });
      app.setSelectedLeague(league);
      TestBed.tick();
      store.updateSettings(SETTINGS);
    };
    const picksFor = async (seed: number): Promise<string[]> => {
      await store.start(seed);
      return store.picks().map((p) => p.playerId);
    };
    const SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
    const draftAll = async (): Promise<string[][]> => {
      const drafts: string[][] = [];
      for (const seed of SEEDS) drafts.push(await picksFor(seed));
      return drafts;
    };
    /** "p4" is the best quarterback of the pool. Mate 2 picks first. */
    const mateTakesQb = () =>
      history.draftsByManager.set(
        new Map([["m2", [1, 2, 3, 4, 5].map((n) => earlyQbDraft(`d${n}`, "m2", "p4"))]]),
      );

    it("REQ-LM-01: needs a selected league", () => {
      expect(store.leagueMatesAvailable()).toBeFalse();
      expect(history.load).not.toHaveBeenCalled();
      selectLeague();
      expect(store.leagueMatesAvailable()).toBeTrue();
      expect(store.settings().likeLeagueMates).toBeTrue();
    });

    it("REQ-LM-02: gives each opponent one league mate and loads their history", async () => {
      selectLeague();
      expect(history.load).toHaveBeenCalledOnceWith({
        managerIds: ["m2", "m3", "m4", "m5", "m6", "m7", "m8"],
        league,
      });
      await store.start(1);
      expect(store.teamRosters().map((t) => t.name)).toEqual([
        "Mate 2",
        "Mate 3",
        "You",
        "Mate 4",
        "Mate 5",
        "Mate 6",
        "Mate 7",
        "Mate 8",
      ]);
    });

    it("REQ-LM-02: only the league mate with the habit acts on it", async () => {
      const before = await draftAll();
      selectLeague();
      mateTakesQb();
      const after = await draftAll();
      const firstPicks = (drafts: string[][]) => drafts.filter((d) => d[0] === "p4").length;
      expect(firstPicks(after)).toBeGreaterThan(firstPicks(before) + 5);
    });

    it("REQ-LM-04: with the switch off the same seed gives the same draft as before", async () => {
      const before = await draftAll();
      selectLeague();
      mateTakesQb();
      expect(await draftAll()).not.toEqual(before);
      store.updateSettings({ likeLeagueMates: false });
      expect(await draftAll()).toEqual(before);
      expect(store.teamRosters()[0].name).toBe("Team 1");
    });

    it("REQ-LM-05: without a history the opponents draft as before", async () => {
      const before = await draftAll();
      selectLeague();
      expect(await draftAll()).toEqual(before);
    });

    it("REQ-LM-05: works while the league mates are loading or cannot be loaded", async () => {
      const before = await draftAll();
      rosters$ = NEVER;
      selectLeague();
      expect(await draftAll()).toEqual(before);

      rosters$ = throwError(() => new Error("offline"));
      store.updateSettings({ likeLeagueMates: false });
      TestBed.tick();
      store.updateSettings({ likeLeagueMates: true });
      TestBed.tick();
      expect(store.leagueMatesFailed()).toBeTrue();
      expect(await draftAll()).toEqual(before);
    });

    it("REQ-LM-01: a switch that is off loads nothing", () => {
      store.updateSettings({ likeLeagueMates: false });
      selectLeague();
      expect(history.load).not.toHaveBeenCalled();
    });
  });
});
