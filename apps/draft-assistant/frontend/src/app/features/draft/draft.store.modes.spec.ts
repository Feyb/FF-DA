import { signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { CfbdService } from "../../core/adapters/cfbd/cfbd.service";
import { NflverseService } from "../../core/adapters/nflverse/nflverse.service";
import { SleeperService } from "../../core/adapters/sleeper/sleeper.service";
import { League, SleeperDraft } from "../../core/models";
import { PlayerNormalizationService } from "../../core/services/player-normalization.service";
import { AppStore } from "../../core/state/app.store";
import { buildMockPool } from "../mock-draft/mock-draft.testing";
import { DraftStore } from "./draft.store";

const league = (id: string, type: number): League =>
  ({
    league_id: id,
    season: "2026",
    settings: { type },
    scoring_settings: { rec: 0.5 },
    roster_positions: ["QB", "RB", "WR", "TE"],
  }) as unknown as League;
const draft = (id: string, leagueId: string, playerType = 0): SleeperDraft => ({
  draft_id: id,
  league_id: leagueId,
  type: "snake",
  status: "complete",
  settings: { teams: 12, rounds: 5, player_type: playerType },
});

describe("DraftStore mode (REQ-DM-01 to REQ-DM-04)", () => {
  const drafts: Record<string, SleeperDraft> = {
    startup: draft("startup", "dyn"),
    rookie: draft("rookie", "dyn", 1),
    season: draft("season", "re"),
  };
  const selectedLeague = signal<League | null>(null);
  let buildPlayerRows: jasmine.Spy;

  function create(): InstanceType<typeof DraftStore> {
    TestBed.resetTestingModule();
    const none$ = of(new Map());
    buildPlayerRows = jasmine
      .createSpy("buildPlayerRows")
      .and.callFake(() => Promise.resolve(buildMockPool(30)));
    TestBed.configureTestingModule({
      providers: [
        DraftStore,
        { provide: AppStore, useValue: { selectedLeague, user: signal(null) } },
        { provide: PlayerNormalizationService, useValue: { buildPlayerRows } },
        {
          provide: SleeperService,
          useValue: {
            getTrendingPlayers: () => of([]),
            getAllPlayers: () => of({}),
            getLeagueRosters: () => of([]),
            getLeagueUsers: () => of([]),
            getLeagueDrafts: () => of([]),
            getDraft: (id: string) => of(drafts[id]),
            getDraftPicks: () => of([]),
            getTradedDraftPicks: () => of([]),
          },
        },
        {
          provide: NflverseService,
          useValue: {
            playerStats$: none$,
            pfrAdvStats$: none$,
            ngsStats$: none$,
            ffOpportunity$: none$,
            draftPicks$: none$,
            rosters$: none$,
          },
        },
        { provide: CfbdService, useValue: { rookieMetricsByName$: none$ } },
      ],
    });
    return TestBed.inject(DraftStore);
  }
  const lastFormat = () => buildPlayerRows.calls.mostRecent().args[0].format;

  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it("switches to rookie mode when a rookie draft is opened after a startup draft", async () => {
    selectedLeague.set(league("dyn", 2));
    const store = create();
    await store.selectDraft("startup");
    expect(store.draftMode()).toBe("startup");
    await store.selectDraft("rookie");
    expect(store.draftMode()).toBe("rookie");
    expect(lastFormat().mode).toBe("rookie");
  });

  it("opens a redraft league in redraft mode", async () => {
    selectedLeague.set(league("re", 0));
    const store = create();
    await store.selectDraft("season");
    expect(store.draftMode()).toBe("redraft");
    expect(lastFormat()).toEqual({ isSuperflex: false, mode: "redraft", receptionPoints: 0.5 });
  });

  it("remembers a manual change for that draft only", async () => {
    selectedLeague.set(league("dyn", 2));
    const store = create();
    await store.selectDraft("startup");
    await store.setDraftMode("redraft");
    expect(store.draftMode()).toBe("redraft");
    expect(lastFormat().mode).toBe("redraft");

    const reloaded = create();
    await reloaded.selectDraft("rookie");
    expect(reloaded.draftMode()).toBe("rookie");
    await reloaded.selectDraft("startup");
    expect(reloaded.draftMode()).toBe("redraft");
  });

  it("polls faster once the draft starts, and not at all after the page is left", async () => {
    selectedLeague.set(league("dyn", 2));
    drafts["live"] = { ...draft("live", "dyn"), status: "pre_draft" };
    const store = create();
    const setTimer = spyOn(window, "setTimeout").and.callThrough();
    const polls = () => setTimer.calls.allArgs().filter(([, ms]) => ms === 1000 || ms === 5000);

    await store.selectDraft("live");
    expect(polls().at(-1)![1]).toBe(5000);

    drafts["live"].status = "drafting";
    await store.refreshNow();
    expect(polls().at(-1)![1]).toBe(1000);

    const before = polls().length;
    const refresh = store.refreshNow();
    TestBed.resetTestingModule();
    await refresh;
    expect(polls().length).toBe(before);
  });
});
