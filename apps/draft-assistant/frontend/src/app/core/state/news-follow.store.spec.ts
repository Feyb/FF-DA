/// <reference types="jasmine" />

import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { SleeperService } from "../adapters/sleeper/sleeper.service";
import type { League, LeagueRoster } from "../models";
import { AppStore } from "./app.store";
import { NEWS_EXCLUDED_KEY, NEWS_FOLLOWS_KEY, NewsFollowStore } from "./news-follow.store";

const USER = { user_id: "me", username: "me", display_name: "Me", avatar: null };

function fakeSleeper(): Partial<SleeperService> {
  return {
    getNflState: () => of({ week: 14, season: "2026", season_type: "regular", display_week: 14 }),
    getLeaguesByUserId: () =>
      of([
        { league_id: "L1", name: "Dynasty", season: "2026" },
        { league_id: "L2", name: "Keeper", season: "2026" },
      ] as unknown as League[]),
    getLeagueRosters: (leagueId: string) =>
      of(
        leagueId === "L1"
          ? ([
              { roster_id: 1, owner_id: "me", players: ["1", "2"] },
              { roster_id: 2, owner_id: "other", players: ["9"] },
            ] as unknown as LeagueRoster[])
          : ([{ roster_id: 1, owner_id: "me", players: ["2", "3"] }] as unknown as LeagueRoster[]),
      ),
  };
}

describe("NewsFollowStore", () => {
  let store: InstanceType<typeof NewsFollowStore>;

  beforeEach(async () => {
    localStorage.removeItem(NEWS_EXCLUDED_KEY);
    localStorage.removeItem(NEWS_FOLLOWS_KEY);
    TestBed.configureTestingModule({
      providers: [{ provide: SleeperService, useValue: fakeSleeper() }],
    });
    TestBed.inject(AppStore).setUser(USER as never);
    store = TestBed.inject(NewsFollowStore);
    await store.refreshRosters();
  });

  afterEach(() => {
    localStorage.removeItem(NEWS_EXCLUDED_KEY);
    localStorage.removeItem(NEWS_FOLLOWS_KEY);
  });

  it("follows the user's players from all leagues, deduplicated", () => {
    expect([...store.followedPlayerIds()].sort()).toEqual(["1", "2", "3"]);
    expect(store.auto().find((a) => a.playerId === "2")?.leagues.length).toBe(2);
    expect(store.leagues().map((l) => l.name)).toEqual(["Dynasty", "Keeper"]);
  });

  it("switches rostered players off via the exclusion list and persists it", () => {
    store.setPlayerFollowed("2", false);
    expect(store.followedPlayerIds().has("2")).toBeFalse();
    expect(JSON.parse(localStorage.getItem(NEWS_EXCLUDED_KEY)!)).toEqual(["2"]);
    store.togglePlayer("2");
    expect(store.followedPlayerIds().has("2")).toBeTrue();
  });

  it("stars non-rostered players and teams", () => {
    store.togglePlayer("42");
    store.toggleTeam("KC");
    expect(store.followedPlayerIds().has("42")).toBeTrue();
    expect(store.followedTeams().has("KC")).toBeTrue();
    expect(JSON.parse(localStorage.getItem(NEWS_FOLLOWS_KEY)!)).toEqual({
      players: ["42"],
      teams: ["KC"],
    });
    store.togglePlayer("42");
    expect(store.followedPlayerIds().has("42")).toBeFalse();
  });

  it("excludes and re-includes a whole league", () => {
    store.excludeLeague("L1");
    expect([...store.followedPlayerIds()]).toEqual(["3"]);
    store.includeLeague("L1");
    expect([...store.followedPlayerIds()].sort()).toEqual(["1", "2", "3"]);
  });
});
