/// <reference types="jasmine" />

import type { NewsItem } from "../adapters/espn/espn-news.models";
import {
  buildAutoFollow,
  buildEspnToSleeperMap,
  countRecentByPlayer,
  easternDateKey,
  isGameDay,
  isPlayerRefreshDue,
  isRefreshDue,
  isRelevant,
  mapWithConcurrency,
  mergeNewsItems,
  NEWS_CONFIG,
  normalizeEspnArticle,
  relativeTime,
  resolveFollowedPlayerIds,
} from "./news.util";

const NOW = Date.parse("2026-12-06T18:00:00Z"); // Sunday 13:00 ET
const MIN = 60_000;
const HOUR = 60 * MIN;

const item = (id: string, published: number, overrides: Partial<NewsItem> = {}): NewsItem => ({
  id,
  source: "espn",
  headline: id,
  description: "",
  published,
  url: null,
  imageUrl: null,
  playerIds: [],
  teams: [],
  type: "Story",
  ...overrides,
});

describe("news.util", () => {
  describe("buildEspnToSleeperMap", () => {
    it("maps espn ids to sleeper ids and skips missing ones", () => {
      const map = buildEspnToSleeperMap({
        "4046": { espn_id: 3916387 },
        "123": { espn_id: null },
        "456": {},
        "789": { espn_id: "4241479" },
      });
      expect(map.get("3916387")).toBe("4046");
      expect(map.get("4241479")).toBe("789");
      expect(map.size).toBe(2);
    });
  });

  describe("normalizeEspnArticle", () => {
    const map = new Map([["3916387", "4046"]]);

    it("maps athlete and team categories", () => {
      const result = normalizeEspnArticle(
        {
          id: 42,
          headline: " Jackson limited ",
          description: "Desc",
          published: "2026-12-05T12:00:00Z",
          type: "HeadlineNews",
          images: [{ url: "https://img/x.jpg" }],
          links: { web: { href: "https://espn.com/a" } },
          categories: [
            { type: "athlete", athleteId: 3916387 },
            { type: "athlete", athleteId: 999 },
            { type: "team", teamId: 33 },
            { type: "team", teamId: 28 },
            { type: "league" },
          ],
        },
        map,
      );
      expect(result).toEqual({
        id: "espn:42",
        source: "espn",
        headline: "Jackson limited",
        description: "Desc",
        published: Date.parse("2026-12-05T12:00:00Z"),
        url: "https://espn.com/a",
        imageUrl: "https://img/x.jpg",
        playerIds: ["4046"],
        teams: ["BAL", "WAS"],
        type: "HeadlineNews",
      });
    });

    it("adds the hint tags from player/team feeds", () => {
      const result = normalizeEspnArticle(
        { id: 1, headline: "H", published: "2026-12-05T12:00:00Z" },
        map,
        { playerId: "99", team: "KC" },
      );
      expect(result?.playerIds).toEqual(["99"]);
      expect(result?.teams).toEqual(["KC"]);
    });

    it("returns null without id, headline or valid date", () => {
      expect(normalizeEspnArticle({ headline: "H", published: "2026-12-05" }, map)).toBeNull();
      expect(normalizeEspnArticle({ id: 1, published: "2026-12-05" }, map)).toBeNull();
      expect(normalizeEspnArticle({ id: 1, headline: "H", published: "nope" }, map)).toBeNull();
    });
  });

  describe("mergeNewsItems", () => {
    it("dedupes by id, unions tags, sorts newest first and drops old items", () => {
      const merged = mergeNewsItems(
        [item("a", NOW - HOUR, { playerIds: ["1"] }), item("old", NOW - NEWS_CONFIG.maxAgeMs - 1)],
        [item("a", NOW - HOUR, { playerIds: ["2"], teams: ["KC"] }), item("b", NOW - MIN)],
        NOW,
      );
      expect(merged.map((i) => i.id)).toEqual(["b", "a"]);
      expect(merged[1].playerIds).toEqual(["1", "2"]);
      expect(merged[1].teams).toEqual(["KC"]);
    });

    it("caps the cache", () => {
      const many = Array.from({ length: NEWS_CONFIG.cacheCap + 20 }, (_, i) =>
        item(String(i), NOW - i * MIN),
      );
      expect(mergeNewsItems([], many, NOW).length).toBe(NEWS_CONFIG.cacheCap);
    });
  });

  describe("game day", () => {
    it("uses the US Eastern calendar date", () => {
      // 02:00 UTC Monday is still Sunday evening in New York.
      expect(easternDateKey(Date.parse("2026-12-08T02:00:00Z"))).toBe("2026-12-07");
    });

    it("is a game day when an event is scheduled today (ET)", () => {
      expect(
        isGameDay(
          { events: [{ date: "2026-12-06T21:25Z", status: { type: { state: "pre" } } }] },
          NOW,
        ),
      ).toBeTrue();
    });

    it("is a game day when a game is live", () => {
      expect(
        isGameDay(
          { events: [{ date: "2026-12-05T01:15Z", status: { type: { state: "in" } } }] },
          NOW,
        ),
      ).toBeTrue();
    });

    it("is not a game day otherwise", () => {
      expect(
        isGameDay(
          { events: [{ date: "2026-12-11T01:15Z", status: { type: { state: "pre" } } }] },
          NOW,
        ),
      ).toBeFalse();
      expect(isGameDay(null, NOW)).toBeFalse();
    });
  });

  describe("refresh rules", () => {
    it("refreshes every 5 minutes on game days and daily otherwise", () => {
      expect(isRefreshDue(null, false, NOW)).toBeTrue();
      expect(isRefreshDue(NOW - 4 * MIN, true, NOW)).toBeFalse();
      expect(isRefreshDue(NOW - 5 * MIN, true, NOW)).toBeTrue();
      expect(isRefreshDue(NOW - 23 * HOUR, false, NOW)).toBeFalse();
      expect(isRefreshDue(NOW - 24 * HOUR, false, NOW)).toBeTrue();
    });

    it("throttles player feeds to 30 minutes on game days only", () => {
      expect(isPlayerRefreshDue(NOW - 10 * MIN, true, NOW)).toBeFalse();
      expect(isPlayerRefreshDue(NOW - 30 * MIN, true, NOW)).toBeTrue();
      expect(isPlayerRefreshDue(NOW - 10 * MIN, false, NOW)).toBeTrue();
    });
  });

  describe("following", () => {
    it("dedupes rostered players across leagues", () => {
      const auto = buildAutoFollow([
        { leagueId: "L1", leagueName: "Dynasty", playerIds: ["1", "2", "0"] },
        { leagueId: "L2", leagueName: "Keeper", playerIds: ["2", "3", "3"] },
      ]);
      expect(auto.map((a) => a.playerId)).toEqual(["1", "2", "3"]);
      expect(auto[1].leagues.map((l) => l.name)).toEqual(["Dynasty", "Keeper"]);
      expect(auto[2].leagues.length).toBe(1);
    });

    it("resolves (auto − excluded) ∪ starred", () => {
      const auto = buildAutoFollow([{ leagueId: "L", leagueName: "L", playerIds: ["1", "2"] }]);
      expect(resolveFollowedPlayerIds(auto, ["2"], ["9", "1"]).sort()).toEqual(["1", "9"]);
    });

    it("matches articles by player or team", () => {
      const players = new Set(["1"]);
      const teams = new Set(["KC"]);
      expect(isRelevant(item("a", NOW, { playerIds: ["1"] }), players, teams)).toBeTrue();
      expect(isRelevant(item("b", NOW, { teams: ["KC"] }), players, teams)).toBeTrue();
      expect(
        isRelevant(item("c", NOW, { playerIds: ["2"], teams: ["BUF"] }), players, teams),
      ).toBeFalse();
    });
  });

  it("counts recent articles per player", () => {
    const counts = countRecentByPlayer(
      [
        item("a", NOW - HOUR, { playerIds: ["1", "2"] }),
        item("b", NOW - 2 * HOUR, { playerIds: ["1"] }),
        item("c", NOW - 49 * HOUR, { playerIds: ["1"] }),
      ],
      NOW,
    );
    expect(counts.get("1")).toBe(2);
    expect(counts.get("2")).toBe(1);
  });

  it("limits concurrency and maps failures to null", async () => {
    let inFlight = 0;
    let peak = 0;
    const results = await mapWithConcurrency([1, 2, 3, 4, 5, 6], 2, async (n) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      if (n === 3) throw new Error("boom");
      return n * 10;
    });
    expect(peak).toBe(2);
    expect(results).toEqual([10, 20, null, 40, 50, 60]);
  });

  it("formats relative time", () => {
    expect(relativeTime(NOW - 10_000, NOW)).toBe("now");
    expect(relativeTime(NOW - 5 * MIN, NOW)).toBe("5m");
    expect(relativeTime(NOW - 3 * HOUR, NOW)).toBe("3h");
    expect(relativeTime(NOW - 50 * HOUR, NOW)).toBe("2d");
  });
});
