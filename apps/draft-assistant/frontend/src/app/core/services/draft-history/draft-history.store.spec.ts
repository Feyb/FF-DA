/// <reference types="jasmine" />

import { TestBed } from "@angular/core/testing";
import { defer, finalize, map, timer } from "rxjs";
import { SleeperService } from "../../adapters/sleeper/sleeper.service";
import type { League, SleeperDraft, SleeperDraftPick } from "../../models";
import { DraftHistoryDb } from "./draft-history.db";
import { DraftHistoryStore } from "./draft-history.store";

const LEAGUE = { league_id: "l26", previous_league_id: "l25", settings: { type: 2 } };
const DAY = 86_400_000;

/** Sleeper with drafts per user; counts what is asked and how much of it at the same time. */
class FakeSleeper {
  readonly asked: string[] = [];
  readonly failing = new Set<string>();
  readonly draftsOf: Record<string, SleeperDraft[]> = {};
  running = 0;
  maxRunning = 0;

  getUserDrafts = (userId: string, season: number) =>
    this.answer(
      `drafts ${userId}`,
      (this.draftsOf[userId] ?? []).filter((d) => d.season === String(season)),
    );
  getDraftPicks = (draftId: string) =>
    this.answer(`picks ${draftId}`, [
      { pick_no: 1, round: 1, player_id: "p1", picked_by: "a" },
      { pick_no: 2, round: 1, player_id: "p2", picked_by: "b" },
    ] as SleeperDraftPick[]);
  getLeagueById = (leagueId: string) =>
    this.answer(`league ${leagueId}`, {
      league_id: leagueId,
      previous_league_id: leagueId === "l25" ? "l24" : null,
    } as League);

  picksAsked = () => this.asked.filter((a) => a.startsWith("picks")).sort();

  private answer<T>(request: string, body: T) {
    return defer(() => {
      this.asked.push(request);
      this.maxRunning = Math.max(this.maxRunning, ++this.running);
      return timer(2).pipe(
        map(() => {
          if (this.failing.has(request)) throw new Error("down");
          return body;
        }),
        finalize(() => this.running--),
      );
    });
  }
}

function draft(id: string, overrides: Partial<SleeperDraft> = {}): SleeperDraft {
  return {
    draft_id: id,
    league_id: "other",
    season: "2025",
    status: "complete",
    type: "snake",
    start_time: Date.UTC(2025, 7, 1),
    settings: { teams: 2, rounds: 1 },
    ...overrides,
  };
}

describe("DraftHistoryStore (REQ-HIST)", () => {
  let sleeper: FakeSleeper;
  let store: InstanceType<typeof DraftHistoryStore>;

  /** As after a reload: only what is stored on the device is left. */
  function reopen(): void {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [{ provide: SleeperService, useValue: sleeper }],
    });
    store = TestBed.inject(DraftHistoryStore);
    sleeper.asked.length = 0;
  }

  async function settled(): Promise<void> {
    const end = Date.now() + 4000;
    do await new Promise((resolve) => setTimeout(resolve, 5));
    while (store.status() === "loading" && Date.now() < end);
  }

  async function load(managerIds: string[], league: typeof LEAGUE | null = null): Promise<void> {
    store.load({ managerIds, league });
    await settled();
  }

  beforeEach(async () => {
    sleeper = new FakeSleeper();
    reopen();
    await TestBed.inject(DraftHistoryDb).clear();
  });

  it("REQ-HIST-01: reads the drafts of all seasons and loads a shared draft once", async () => {
    sleeper.draftsOf["a"] = [draft("old", { season: "2019" }), draft("shared")];
    sleeper.draftsOf["b"] = [draft("shared"), draft("auction", { type: "auction" })];

    await load(["a", "b"]);

    expect(store.status()).toBe("ready");
    expect(sleeper.picksAsked()).toEqual(["picks old", "picks shared"]);
    expect(
      store
        .draftsByManager()
        .get("a")!
        .map((d) => d.draftId)
        .sort(),
    ).toEqual(["old", "shared"]);
  });

  it("REQ-HIST-04: asks for at most 8 things at a time", async () => {
    sleeper.draftsOf["a"] = Array.from({ length: 30 }, (_, i) => draft(`d${i}`));
    await load(["a", "b", "c"], LEAGUE);
    expect(sleeper.maxRunning).toBe(8);
    expect(store.drafts().length).toBe(30);
  });

  it("REQ-HIST-05: asks for nothing again on the same day", async () => {
    sleeper.draftsOf["a"] = [draft("d1")];
    await load(["a"], LEAGUE);
    const before = store.drafts();

    reopen();
    await load(["a"], LEAGUE);

    expect(sleeper.asked).toEqual([]);
    expect(store.drafts()).toEqual(before);
    expect(store.ownLeagueIds()).toEqual(["l26", "l25", "l24"]);
  });

  it("REQ-HIST-05: a day later it checks the list and loads only the new draft", async () => {
    sleeper.draftsOf["a"] = [draft("d1")];
    await load(["a"]);

    reopen();
    sleeper.draftsOf["a"].push(draft("d2"));
    const later = Date.now() + DAY;
    spyOn(Date, "now").and.callFake(() => later);
    store.load({ managerIds: ["a"], league: null });
    while (store.status() === "loading") await new Promise((resolve) => setTimeout(resolve, 5));

    expect(sleeper.picksAsked()).toEqual(["picks d2"]);
    expect(store.drafts().length).toBe(2);
  });

  it("REQ-HIST-06: keeps what it got after a failure and asks only for the rest", async () => {
    sleeper.draftsOf["a"] = [draft("d1"), draft("d2")];
    sleeper.failing.add("picks d2");
    await load(["a"]);
    expect(store.status()).toBe("failed");
    expect(store.drafts().map((d) => d.draftId)).toEqual(["d1"]);

    sleeper.failing.clear();
    sleeper.asked.length = 0;
    store.retry();
    await settled();

    expect(store.status()).toBe("ready");
    expect(sleeper.picksAsked()).toEqual(["picks d2"]);
    expect(store.drafts().length).toBe(2);
  });

  it("REQ-HIST-06: a failed list of drafts is asked for again", async () => {
    sleeper.failing.add("drafts a");
    await load(["a"]);
    expect(store.status()).toBe("failed");

    sleeper.failing.clear();
    sleeper.draftsOf["a"] = [draft("d1")];
    reopen();
    await load(["a"]);
    expect(store.drafts().length).toBe(1);
  });

  it("REQ-HIST-07: deletes the history, also while it loads", async () => {
    sleeper.draftsOf["a"] = [draft("d1")];
    await load(["a"]);
    store.load({ managerIds: ["a", "b"], league: LEAGUE });
    await store.deleteHistory();

    expect(store.status()).toBe("deleted");
    expect(store.drafts()).toEqual([]);

    reopen();
    await load(["a"]);
    expect(sleeper.picksAsked()).toEqual(["picks d1"]);
  });

  describe("REQ-HIST-02: a draft of the user's league has the kind the opened draft would get", () => {
    const kindOf = async (league: typeof LEAGUE, past: Partial<SleeperDraft>) => {
      await store.deleteHistory();
      sleeper.draftsOf["a"] = [draft("past", past)];
      await load(["a"], league);
      return store.draftsByManager().get("a")![0].mode;
    };
    const keeper = { ...LEAGUE, settings: { type: 1 } };
    const redraft = { ...LEAGUE, settings: { type: 0 } };
    const halfPpr = { metadata: { scoring_type: "half_ppr" } };
    const fourDynastyRounds = {
      metadata: { scoring_type: "dynasty_2qb" },
      settings: { teams: 2, rounds: 4, player_type: 0 },
    };

    it("a keeper league drafts by dynasty values, also in its earlier seasons", async () => {
      expect(await kindOf(keeper, { ...halfPpr, league_id: "l26" })).toBe("startup");
      expect(await kindOf(keeper, { ...halfPpr, league_id: "l24" })).toBe("startup");
    });

    it("a short dynasty draft that allows veterans is a startup", async () => {
      expect(await kindOf(LEAGUE, { ...fourDynastyRounds, league_id: "l25" })).toBe("startup");
    });

    it("a draft for rookies only stays a rookie draft", async () => {
      const settings = { teams: 2, rounds: 4, player_type: 1 };
      expect(await kindOf(LEAGUE, { ...fourDynastyRounds, settings, league_id: "l25" })).toBe(
        "rookie",
      );
    });

    it("another league's draft is judged by itself", async () => {
      expect(await kindOf(keeper, halfPpr)).toBe("redraft");
      expect(await kindOf(redraft, fourDynastyRounds)).toBe("rookie");
    });
  });

  it("a manager who made no pick in a draft has no history from it", async () => {
    sleeper.draftsOf["c"] = [draft("d1")];
    await load(["c"]);
    expect(store.draftsByManager().get("c")).toBeUndefined();
  });
});
