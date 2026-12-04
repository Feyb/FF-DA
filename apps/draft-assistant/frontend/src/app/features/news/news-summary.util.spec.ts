/// <reference types="jasmine" />

import type { NewsItem } from "../../core/adapters/espn/espn-news.models";
import { buildNewsSummaryContext, NEWS_SUMMARY_MAX_ARTICLES } from "./news-summary.util";

const NOW = Date.parse("2026-12-06T18:00:00Z");

const item = (id: string, minutesAgo: number, overrides: Partial<NewsItem> = {}): NewsItem => ({
  id,
  source: "espn",
  headline: `H${id}`,
  description: `D${id}`,
  published: NOW - minutesAgo * 60_000,
  url: null,
  imageUrl: null,
  playerIds: [],
  teams: [],
  type: "Story",
  ...overrides,
});

describe("buildNewsSummaryContext", () => {
  const info = (id: string) => ({
    id,
    name: `Name ${id}`,
    position: "WR",
    team: "KC",
    hasEspnId: true,
  });

  it("keeps only followed players and teams, with leagues", () => {
    const ctx = buildNewsSummaryContext({
      items: [
        item("a", 10, { playerIds: ["1", "9"], teams: ["KC", "BUF"] }),
        item("b", 5, { playerIds: ["2"] }),
      ],
      followedPlayerIds: new Set(["1", "2", "3"]),
      followedTeams: ["KC"],
      auto: [{ playerId: "1", leagues: [{ id: "L1", name: "Dynasty" }] }],
      starred: ["2"],
      info,
      now: NOW,
    });
    expect(ctx.articles.map((a) => a.headline)).toEqual(["Hb", "Ha"]);
    expect(ctx.articles[1].players).toEqual(["1"]);
    expect(ctx.articles[1].teams).toEqual(["KC"]);
    expect(ctx.players.map((p) => p.id).sort()).toEqual(["1", "2"]);
    expect(ctx.players.find((p) => p.id === "1")?.leagues).toEqual(["Dynasty"]);
    expect(ctx.players.find((p) => p.id === "2")?.starred).toBeTrue();
  });

  it("caps the number of articles", () => {
    const items = Array.from({ length: NEWS_SUMMARY_MAX_ARTICLES + 5 }, (_, i) => item(`${i}`, i));
    const ctx = buildNewsSummaryContext({
      items,
      followedPlayerIds: new Set(),
      followedTeams: [],
      auto: [],
      starred: [],
      info,
      now: NOW,
    });
    expect(ctx.articles.length).toBe(NEWS_SUMMARY_MAX_ARTICLES);
  });
});
