/// <reference types="jasmine" />

import { TestBed } from "@angular/core/testing";
import { of } from "rxjs";
import { EspnNewsService, EspnNewsQuery } from "../adapters/espn/espn-news.service";
import type { EspnNewsResponse } from "../adapters/espn/espn-news.models";
import { SleeperService } from "../adapters/sleeper/sleeper.service";
import type { SleeperCatalogPlayer } from "../models";
import { NEWS_EXCLUDED_KEY, NEWS_FOLLOWS_KEY, NewsFollowStore } from "./news-follow.store";
import { NEWS_CACHE_KEY, NewsStore } from "./news.store";

const recent = (hoursAgo: number): string =>
  new Date(Date.now() - hoursAgo * 3_600_000).toISOString();

describe("NewsStore", () => {
  let store: InstanceType<typeof NewsStore>;
  let follow: InstanceType<typeof NewsFollowStore>;
  let queries: EspnNewsQuery[];

  beforeEach(() => {
    [NEWS_CACHE_KEY, NEWS_EXCLUDED_KEY, NEWS_FOLLOWS_KEY].forEach((k) =>
      localStorage.removeItem(k),
    );
    queries = [];
    const espn: Partial<EspnNewsService> = {
      getNews: (q: EspnNewsQuery = {}) => {
        queries.push(q);
        const res: EspnNewsResponse = q.athlete
          ? { articles: [{ id: 3, headline: "Player feed", published: recent(1) }] }
          : q.team
            ? { articles: [{ id: 2, headline: "Team feed", published: recent(2) }] }
            : {
                articles: [
                  {
                    id: 1,
                    headline: "General",
                    published: recent(3),
                    categories: [{ type: "athlete", athleteId: 555 }],
                  },
                  { id: 4, headline: "Other", published: recent(4) },
                ],
              };
        return of(res);
      },
      getScoreboard: () => of({ events: [] }),
    };
    const sleeper: Partial<SleeperService> = {
      getAllPlayers: () =>
        of({ "100": { espn_id: 555 }, "200": { espn_id: 777 } } as Record<
          string,
          SleeperCatalogPlayer
        >),
      getTrendingPlayers: () => of([{ player_id: "100", count: 5 }]),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: EspnNewsService, useValue: espn },
        { provide: SleeperService, useValue: sleeper },
      ],
    });
    follow = TestBed.inject(NewsFollowStore);
    store = TestBed.inject(NewsStore);
  });

  afterEach(() =>
    [NEWS_CACHE_KEY, NEWS_EXCLUDED_KEY, NEWS_FOLLOWS_KEY].forEach((k) =>
      localStorage.removeItem(k),
    ),
  );

  it("fetches general, team and player feeds and merges them", async () => {
    follow.togglePlayer("200");
    follow.toggleTeam("KC");
    await store.refresh({ players: true });

    expect(queries).toContain(jasmine.objectContaining({ team: 12 }));
    expect(queries).toContain(jasmine.objectContaining({ athlete: "777" }));
    expect(store.items().map((i) => i.headline)).toEqual([
      "Player feed",
      "Team feed",
      "General",
      "Other",
    ]);
    expect(store.items()[2].playerIds).toEqual(["100"]);
    expect(store.trendingAdds().length).toBe(1);
    expect(store.status()).toBe("ready");
    expect(localStorage.getItem(NEWS_CACHE_KEY)).not.toBeNull();
  });

  it("filters relevant items by followed players and teams", async () => {
    follow.togglePlayer("100");
    await store.refresh({ players: false });
    expect(store.relevantItems().map((i) => i.headline)).toEqual(["General"]);
    expect(store.recentCountByPlayer().get("100")).toBe(1);
  });

  it("counts unread relevant items after the first refresh", async () => {
    follow.togglePlayer("100");
    await store.refresh({ players: false });
    // First refresh sets the baseline → nothing unread yet.
    expect(store.unreadCount()).toBe(0);
    store.markAllSeen();
    expect(store.lastSeenAt()).not.toBeNull();
  });
});
