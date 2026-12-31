/**
 * Sleeper's scoring keys are the same as its stat keys. Scoring is linear, so a season total
 * scores exactly the same as the sum of its weeks.
 */

export type StatLine = Record<string, number>;
export type ScoringSettings = Record<string, number>;
export type FantasyPosition = "QB" | "RB" | "WR" | "TE";

export const FANTASY_POSITIONS: readonly FantasyPosition[] = ["QB", "RB", "WR", "TE"];

export type SleeperPointsKey = "pts_ppr" | "pts_half_ppr" | "pts_std";

export interface SeasonSummary {
  playerId: string;
  position: FantasyPosition;
  season: number;
  gp: number;
  points: number;
  ppg: number;
  posFinish: number | null;
  ppgRank: number | null;
  stats: StatLine;
}

export interface GameLogEntry {
  week: number;
  team: string | null;
  opponent: string | null;
  isAway: boolean;
  played: boolean;
  points: number;
  weeklyRank: number | null;
  stats: StatLine;
}

export interface ConsistencySummary {
  games: number;
  top12: number;
  top24: number;
  boomPct: number | null;
  bustPct: number | null;
  high: number | null;
  low: number | null;
  median: number | null;
}

export function toScoringSettings(
  raw: Record<string, unknown> | null | undefined,
): ScoringSettings | null {
  if (!raw) return null;
  const out: ScoringSettings = {};
  for (const [key, value] of Object.entries(raw)) {
    const n = typeof value === "number" ? value : Number(value);
    if (Number.isFinite(n) && n !== 0) out[key] = n;
  }
  return Object.keys(out).length > 0 ? out : null;
}

export function sleeperPointsKey(scoring: ScoringSettings | null): SleeperPointsKey {
  // No league → Half-PPR. With a league, a missing `rec` means 0 (zero weights are dropped).
  const rec = scoring ? (scoring["rec"] ?? 0) : 0.5;
  if (rec >= 1) return "pts_ppr";
  if (rec <= 0) return "pts_std";
  return "pts_half_ppr";
}

export function scoreStatLine(
  stats: StatLine | null | undefined,
  scoring: ScoringSettings | null,
): number {
  if (!stats) return 0;
  if (!scoring) return round2(stats["pts_half_ppr"] ?? 0);
  let pts = 0;
  for (const [key, weight] of Object.entries(scoring)) {
    const value = stats[key];
    if (typeof value === "number" && Number.isFinite(value)) pts += value * weight;
  }
  return round2(pts);
}

/** Stats that show a projection has raw numbers for an offensive player. */
const OFFENSIVE_STATS = ["pass_yd", "rush_yd", "rec_yd", "rec"];

export function projectedPoints(
  projection: Partial<StatLine> | null | undefined,
  scoring: ScoringSettings | null,
  position: string | null | undefined,
): number | null {
  if (!projection) return null;
  const hasRawStats = OFFENSIVE_STATS.some((key) => typeof projection[key] === "number");
  if (!scoring || !hasRawStats || !isFantasyPosition(position)) {
    return projection[sleeperPointsKey(scoring)] ?? null;
  }
  const stats = { ...projection } as StatLine;
  // The bonus per reception (TE premium) needs only the projected receptions.
  stats[`bonus_rec_${position.toLowerCase()}`] ??= stats["rec"] ?? 0;
  return scoreStatLine(stats, scoring);
}

export function scoringLabel(scoring: ScoringSettings | null): string {
  if (!scoring) return "Half-PPR";
  const rec = scoring["rec"] ?? 0;
  const recLabel = rec >= 1 ? "PPR" : rec > 0 ? "Half-PPR" : "Standard";
  const passTd = scoring["pass_td"];
  return passTd && passTd !== 4
    ? `League · ${recLabel} · ${passTd}pt pass TD`
    : `League · ${recLabel}`;
}

export function minGamesForPpgRank(maxGames: number): number {
  return Math.max(1, Math.min(4, Math.ceil(maxGames / 2)));
}

export function buildSeasonSummaries(
  season: number,
  totals: Map<string, StatLine>,
  positionById: (playerId: string) => string | null | undefined,
  scoring: ScoringSettings | null,
): Map<string, SeasonSummary> {
  const byPos = new Map<FantasyPosition, SeasonSummary[]>();
  let maxGames = 0;

  for (const [playerId, stats] of totals) {
    const pos = positionById(playerId);
    if (!isFantasyPosition(pos)) continue;
    const gp = stats["gp"] ?? 0;
    if (gp <= 0) continue;
    maxGames = Math.max(maxGames, gp);
    const points = scoreStatLine(stats, scoring);
    const summary: SeasonSummary = {
      playerId,
      position: pos,
      season,
      gp,
      points,
      ppg: round2(points / gp),
      posFinish: null,
      ppgRank: null,
      stats,
    };
    const list = byPos.get(pos) ?? [];
    list.push(summary);
    byPos.set(pos, list);
  }

  const minGames = minGamesForPpgRank(maxGames);
  const out = new Map<string, SeasonSummary>();
  for (const list of byPos.values()) {
    [...list].sort((a, b) => b.points - a.points).forEach((s, i) => (s.posFinish = i + 1));
    list
      .filter((s) => s.gp >= minGames)
      .sort((a, b) => b.ppg - a.ppg)
      .forEach((s, i) => (s.ppgRank = i + 1));
    for (const s of list) out.set(s.playerId, s);
  }
  return out;
}

export interface SleeperGameLogRow {
  week?: number | null;
  team?: string | null;
  opponent?: string | null;
  is_away_team?: boolean | null;
  stats?: Record<string, number> | null;
}

export function buildGameLog(
  raw: Record<string, SleeperGameLogRow | null> | null | undefined,
  scoring: ScoringSettings | null,
): GameLogEntry[] {
  const rankKey = sleeperPointsKey(scoring).replace("pts_", "pos_rank_");
  const entries: GameLogEntry[] = [];
  for (const [weekKey, row] of Object.entries(raw ?? {})) {
    if (!row) continue;
    const week = Number(row.week ?? weekKey);
    if (!Number.isFinite(week)) continue;
    const stats = row.stats ?? {};
    const played = (stats["gp"] ?? 0) > 0;
    const rank = stats[rankKey];
    entries.push({
      week,
      team: row.team ?? null,
      opponent: row.opponent ?? null,
      isAway: !!row.is_away_team,
      played,
      points: played ? scoreStatLine(stats, scoring) : 0,
      weeklyRank: played && typeof rank === "number" && rank > 0 && rank < 999 ? rank : null,
      stats,
    });
  }
  return entries.sort((a, b) => a.week - b.week);
}

export function summarizeConsistency(
  log: GameLogEntry[],
  position: string | null | undefined,
): ConsistencySummary {
  const played = log.filter((g) => g.played);
  const games = played.length;
  const top12 = played.filter((g) => g.weeklyRank !== null && g.weeklyRank <= 12).length;
  const top24 = played.filter((g) => g.weeklyRank !== null && g.weeklyRank <= 24).length;
  const bustLine = position === "QB" || position === "TE" ? 24 : 36;
  const busts = played.filter((g) => g.weeklyRank === null || g.weeklyRank > bustLine).length;
  const pts = played.map((g) => g.points).sort((a, b) => a - b);
  return {
    games,
    top12,
    top24,
    boomPct: games ? top12 / games : null,
    bustPct: games ? busts / games : null,
    high: games ? pts[pts.length - 1] : null,
    low: games ? pts[0] : null,
    median: games ? median(pts) : null,
  };
}

export function primaryTeam(log: GameLogEntry[]): string | null {
  const counts = new Map<string, number>();
  for (const g of log) if (g.played && g.team) counts.set(g.team, (counts.get(g.team) ?? 0) + 1);
  let best: string | null = null;
  let bestN = 0;
  for (const [team, n] of counts) {
    if (n > bestN) {
      best = team;
      bestN = n;
    }
  }
  return best;
}

export function ratio(num: number | undefined, den: number | undefined): number | null {
  if (!num && num !== 0) return null;
  if (!den) return null;
  return num / den;
}

export function isFantasyPosition(pos: unknown): pos is FantasyPosition {
  return pos === "QB" || pos === "RB" || pos === "WR" || pos === "TE";
}

function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : round2((sorted[mid - 1] + sorted[mid]) / 2);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
