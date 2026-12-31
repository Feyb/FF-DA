import { ESPN_TEAM_ID_TO_SLEEPER } from "../constants/espn-teams";
import type {
  EspnNewsArticle,
  EspnScoreboardResponse,
  NewsItem,
} from "../adapters/espn/espn-news.models";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const NEWS_CONFIG = {
  maxAgeMs: 7 * DAY,
  cacheCap: 300,
  gameDayIntervalMs: 5 * MINUTE,
  gameDayPlayerIntervalMs: 30 * MINUTE,
  offDayIntervalMs: DAY,
  gameDayCheckIntervalMs: 30 * MINUTE,
  tickMs: MINUTE,
  badgeWindowMs: 48 * HOUR,
  concurrency: 4,
  generalLimit: 50,
} as const;

export function buildEspnToSleeperMap(
  players: Record<string, { espn_id?: string | number | null } | null | undefined>,
): Map<string, string> {
  const map = new Map<string, string>();
  for (const [sleeperId, p] of Object.entries(players)) {
    const espnId = p?.espn_id;
    if (espnId === null || espnId === undefined || espnId === "") continue;
    map.set(String(espnId), sleeperId);
  }
  return map;
}

export function espnIdFor(
  players: Record<string, { espn_id?: string | number | null } | null | undefined>,
  sleeperId: string,
): string | null {
  const espnId = players[sleeperId]?.espn_id;
  return espnId === null || espnId === undefined || espnId === "" ? null : String(espnId);
}

export interface NewsTagHint {
  playerId?: string;
  team?: string;
}

export function normalizeEspnArticle(
  article: EspnNewsArticle,
  espnToSleeper: ReadonlyMap<string, string>,
  hint: NewsTagHint = {},
): NewsItem | null {
  const rawId = article.id ?? article.dataSourceIdentifier;
  const published = article.published ? Date.parse(article.published) : NaN;
  if (rawId === undefined || rawId === null || !article.headline || Number.isNaN(published)) {
    return null;
  }

  const playerIds = new Set<string>();
  const teams = new Set<string>();
  for (const c of article.categories ?? []) {
    if (c.type === "athlete" && c.athleteId !== undefined) {
      const id = espnToSleeper.get(String(c.athleteId));
      if (id) playerIds.add(id);
    } else if (c.type === "team" && c.teamId !== undefined) {
      const abbr = ESPN_TEAM_ID_TO_SLEEPER[String(c.teamId)];
      if (abbr) teams.add(abbr);
    }
  }
  if (hint.playerId) playerIds.add(hint.playerId);
  if (hint.team) teams.add(hint.team);

  return {
    id: `espn:${rawId}`,
    source: "espn",
    headline: article.headline.trim(),
    description: (article.description ?? "").trim(),
    published,
    url: article.links?.web?.href ?? article.links?.mobile?.href ?? null,
    imageUrl: article.images?.find((i) => !!i.url)?.url ?? null,
    playerIds: [...playerIds],
    teams: [...teams],
    type: article.type ?? "",
  };
}

export function mergeNewsItems(
  existing: readonly NewsItem[],
  incoming: readonly NewsItem[],
  now: number,
): NewsItem[] {
  const byId = new Map<string, NewsItem>();
  for (const item of [...existing, ...incoming]) {
    const prev = byId.get(item.id);
    byId.set(
      item.id,
      prev
        ? {
            ...item,
            playerIds: [...new Set([...prev.playerIds, ...item.playerIds])],
            teams: [...new Set([...prev.teams, ...item.teams])],
          }
        : item,
    );
  }
  const cutoff = now - NEWS_CONFIG.maxAgeMs;
  return [...byId.values()]
    .filter((i) => i.published >= cutoff)
    .sort((a, b) => b.published - a.published)
    .slice(0, NEWS_CONFIG.cacheCap);
}

export function easternDateKey(ms: number): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

export function isGameDay(scoreboard: EspnScoreboardResponse | null, now: number): boolean {
  const today = easternDateKey(now);
  return (scoreboard?.events ?? []).some((e) => {
    if (e.status?.type?.state === "in") return true;
    const t = e.date ? Date.parse(e.date) : NaN;
    return !Number.isNaN(t) && easternDateKey(t) === today;
  });
}

export function isGameDayCheckDue(checkedAt: number | null, now: number): boolean {
  return checkedAt === null || now - checkedAt >= NEWS_CONFIG.gameDayCheckIntervalMs;
}

export function isRefreshDue(lastRefreshAt: number | null, gameDay: boolean, now: number): boolean {
  if (lastRefreshAt === null) return true;
  const interval = gameDay ? NEWS_CONFIG.gameDayIntervalMs : NEWS_CONFIG.offDayIntervalMs;
  return now - lastRefreshAt >= interval;
}

export function isPlayerRefreshDue(
  lastPlayerRefreshAt: number | null,
  gameDay: boolean,
  now: number,
): boolean {
  if (lastPlayerRefreshAt === null || !gameDay) return true;
  return now - lastPlayerRefreshAt >= NEWS_CONFIG.gameDayPlayerIntervalMs;
}

export interface AutoFollowEntry {
  playerId: string;
  leagues: { id: string; name: string }[];
}

export function buildAutoFollow(
  rostersByLeague: readonly {
    leagueId: string;
    leagueName: string;
    playerIds: readonly string[];
  }[],
): AutoFollowEntry[] {
  const byId = new Map<string, AutoFollowEntry>();
  for (const league of rostersByLeague) {
    for (const playerId of new Set(league.playerIds)) {
      if (!playerId || playerId === "0") continue;
      const entry = byId.get(playerId) ?? { playerId, leagues: [] };
      entry.leagues.push({ id: league.leagueId, name: league.leagueName });
      byId.set(playerId, entry);
    }
  }
  return [...byId.values()];
}

export function resolveFollowedPlayerIds(
  auto: readonly AutoFollowEntry[],
  excluded: readonly string[],
  starred: readonly string[],
): string[] {
  const ex = new Set(excluded);
  const ids = new Set(auto.map((a) => a.playerId).filter((id) => !ex.has(id)));
  for (const id of starred) ids.add(id);
  return [...ids];
}

export function isRelevant(
  item: NewsItem,
  players: ReadonlySet<string>,
  teams: ReadonlySet<string>,
): boolean {
  return item.playerIds.some((id) => players.has(id)) || item.teams.some((t) => teams.has(t));
}

export function countRecentByPlayer(
  items: readonly NewsItem[],
  now: number,
  windowMs: number = NEWS_CONFIG.badgeWindowMs,
): Map<string, number> {
  const counts = new Map<string, number>();
  const cutoff = now - windowMs;
  for (const item of items) {
    if (item.published < cutoff) continue;
    for (const id of item.playerIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<(R | null)[]> {
  const results: (R | null)[] = Array.from({ length: items.length }, () => null);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = await fn(items[i]);
      } catch {
        results[i] = null;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export function relativeTime(ms: number, now: number): string {
  const diff = Math.max(0, now - ms);
  if (diff < MINUTE) return "now";
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h`;
  return `${Math.floor(diff / DAY)}d`;
}
