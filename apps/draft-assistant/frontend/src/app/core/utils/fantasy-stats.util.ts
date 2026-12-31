/**
 * Pure fantasy-stat math for the player stats panel and the Players list.
 *
 * Points are computed from raw Sleeper stat lines with the selected league's own
 * `scoring_settings` (Sleeper's scoring keys are the same as its stat keys, e.g.
 * `pass_td`, `rec`, `bonus_rec_te`), so totals match what Sleeper shows for that
 * league. Scoring is linear, so a season total stat line scores exactly the same
 * as the sum of its weeks.
 */

export type StatLine = Record<string, number>;
export type ScoringSettings = Record<string, number>;
export type FantasyPosition = "QB" | "RB" | "WR" | "TE";

export const FANTASY_POSITIONS: readonly FantasyPosition[] = ["QB", "RB", "WR", "TE"];

/** Sleeper's own pre-computed points key matching the league's reception scoring. */
export type SleeperPointsKey = "pts_ppr" | "pts_half_ppr" | "pts_std";

export interface SeasonSummary {
  playerId: string;
  position: FantasyPosition;
  season: number;
  gp: number;
  points: number;
  ppg: number;
  /** Rank by total points within position (1 = best), e.g. WR8. */
  posFinish: number | null;
  /** Rank by points per game within position, among players with enough games. */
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
  /** Sleeper's weekly positional rank (by the league's reception scoring); null if not ranked. */
  weeklyRank: number | null;
  stats: StatLine;
}

export interface ConsistencySummary {
  games: number;
  top12: number;
  top24: number;
  /** Share of games that were a top-12 week. */
  boomPct: number | null;
  /** Share of games outside the startable range (top-36 RB/WR, top-24 QB/TE). */
  bustPct: number | null;
  high: number | null;
  low: number | null;
  median: number | null;
}

/** Normalise a league's `scoring_settings` to numbers; null when none are available. */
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

/**
 * Fantasy points for a stat line. With league scoring: Σ stat × weight.
 * Without (no league selected): Sleeper's own Half-PPR total.
 */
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

/**
 * Projected points of one week in the league's own scoring (REQ-WP-01, REQ-WP-02).
 * Kickers, defenses and projections without raw stats use Sleeper's points for the
 * league's reception scoring. Null = no projection.
 */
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

/** Label of the scoring behind a points value, e.g. "League · PPR · 6pt pass TD". */
export function scoringLabel(scoring: ScoringSettings | null): string {
  if (!scoring) return "Half-PPR";
  const rec = scoring["rec"] ?? 0;
  const recLabel = rec >= 1 ? "PPR" : rec > 0 ? "Half-PPR" : "Standard";
  const passTd = scoring["pass_td"];
  return passTd && passTd !== 4
    ? `League · ${recLabel} · ${passTd}pt pass TD`
    : `League · ${recLabel}`;
}

/** Minimum games for a PPG rank: 4, or half the season so far early in the year. */
export function minGamesForPpgRank(maxGames: number): number {
  return Math.max(1, Math.min(4, Math.ceil(maxGames / 2)));
}

/**
 * Score every fantasy-position player in a season and rank them within position
 * by total points (finish) and by PPG.
 */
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

/** Raw row shape of `api.sleeper.com/stats/nfl/player/{id}?grouping=week`. */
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

/** Most frequent team in a game log (the player's main team that season). */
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

/** Safe division → null when the denominator is 0/missing. */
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
