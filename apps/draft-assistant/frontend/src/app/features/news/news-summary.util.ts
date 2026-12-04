import type { NewsItem } from "../../core/adapters/espn/espn-news.models";
import type { CatalogPlayerInfo } from "../../core/services/player-catalog.service";
import type { AutoFollowEntry } from "../../core/utils/news.util";

/** Max articles sent to the model (newest first). */
export const NEWS_SUMMARY_MAX_ARTICLES = 60;

export interface NewsSummaryContext {
  today: string;
  players: {
    id: string;
    name: string;
    pos: string;
    team: string | null;
    leagues: string[];
    starred: boolean;
  }[];
  teams: string[];
  articles: {
    date: string;
    headline: string;
    description: string;
    players: string[];
    teams: string[];
  }[];
}

/**
 * Context for "Summarize my news": followed articles from the cache (≤ 7 days,
 * newest first, capped) and only the followed players those articles mention.
 */
export function buildNewsSummaryContext(input: {
  items: readonly NewsItem[];
  followedPlayerIds: ReadonlySet<string>;
  followedTeams: readonly string[];
  auto: readonly AutoFollowEntry[];
  starred: readonly string[];
  info: (id: string) => CatalogPlayerInfo;
  now: number;
}): NewsSummaryContext {
  const teams = new Set(input.followedTeams);
  const articles = [...input.items]
    .sort((a, b) => b.published - a.published)
    .slice(0, NEWS_SUMMARY_MAX_ARTICLES);

  const mentioned = new Set<string>();
  for (const a of articles) {
    for (const id of a.playerIds) if (input.followedPlayerIds.has(id)) mentioned.add(id);
  }
  const leaguesById = new Map(input.auto.map((a) => [a.playerId, a.leagues.map((l) => l.name)]));
  const starred = new Set(input.starred);

  return {
    today: new Date(input.now).toISOString().slice(0, 10),
    players: [...mentioned].map((id) => {
      const info = input.info(id);
      return {
        id,
        name: info.name,
        pos: info.position,
        team: info.team,
        leagues: leaguesById.get(id) ?? [],
        starred: starred.has(id),
      };
    }),
    teams: [...teams],
    articles: articles.map((a) => ({
      date: new Date(a.published).toISOString().slice(0, 16).replace("T", " "),
      headline: a.headline,
      description: a.description,
      players: a.playerIds.filter((id) => input.followedPlayerIds.has(id)),
      teams: a.teams.filter((t) => teams.has(t)),
    })),
  };
}
