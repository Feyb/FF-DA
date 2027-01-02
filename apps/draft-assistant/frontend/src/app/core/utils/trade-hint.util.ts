import { scoreStatLine, type ScoringSettings, type StatLine } from "./fantasy-stats.util";

export interface PlayerWeek {
  week: number;
  real: StatLine;
  expected: StatLine;
}

export interface PointsPerGame {
  games: number;
  real: number;
  expected: number;
  /** Real minus expected. */
  difference: number;
}

export interface TradeHint {
  kind: "buy" | "sell";
  recent: PointsPerGame;
  season: PointsPerGame;
  /** The season average points the same way, so it is more than a short streak. */
  allSeason: boolean;
}

export const HINT_LABELS: Record<TradeHint["kind"], string> = { buy: "Buy low", sell: "Sell high" };

/** The user can buy only from other teams and sell only his own. Free agents are on the Waivers page. */
export function fitsOwner(
  kind: TradeHint["kind"],
  ownerRosterId: number | undefined,
  userRosterId: number | null | undefined,
): boolean {
  if (ownerRosterId === undefined || userRosterId === null || userRosterId === undefined)
    return false;
  return (ownerRosterId === userRosterId) === (kind === "sell");
}

/** Quarterbacks are left out, because a benching looks like bad luck. */
export const HINT_POSITIONS = ["RB", "WR", "TE"] as const;
export type HintPosition = (typeof HINT_POSITIONS)[number];

export const MIN_HINT_GAMES = 3;
const HINT_WEEKS = 4;
const MIN_EXPECTED = 8;
const MIN_DIFFERENCE = 3;
const MIN_SEASON_DIFFERENCE = 1;

export function lastWeeks(players: Iterable<{ weeks: PlayerWeek[] }>): number[] {
  const weeks = new Set([...players].flatMap((player) => player.weeks.map((w) => w.week)));
  return [...weeks].sort((a, b) => a - b).slice(-HINT_WEEKS);
}

export function tradeHint(
  weeks: PlayerWeek[],
  recentWeeks: number[],
  position: string | null | undefined,
  scoring: ScoringSettings,
): TradeHint | null {
  if (!HINT_POSITIONS.some((p) => p === position)) return null;
  const played = weeks.filter((w) => recentWeeks.includes(w.week));
  if (played.length < MIN_HINT_GAMES) return null;
  const recent = pointsPerGame(played, position!, scoring);
  if (recent.expected < MIN_EXPECTED || Math.abs(recent.difference) < MIN_DIFFERENCE) return null;

  const season = pointsPerGame(weeks, position!, scoring);
  const direction = Math.sign(recent.difference);
  return {
    kind: direction < 0 ? "buy" : "sell",
    recent,
    season,
    allSeason: season.difference * direction >= MIN_SEASON_DIFFERENCE,
  };
}

function pointsPerGame(
  weeks: PlayerWeek[],
  position: string,
  scoring: ScoringSettings,
): PointsPerGame {
  const total = (side: "real" | "expected") =>
    scoreStatLine(withPositionStats(sumStats(weeks.map((w) => w[side])), position), scoring);
  const games = weeks.length;
  const real = total("real");
  const expected = total("expected");
  return {
    games,
    real: real / games,
    expected: expected / games,
    // Floating point noise must not decide at the limit of exactly 3 points.
    difference: Math.round((real - expected) * 100) / 100 / games,
  };
}

function sumStats(lines: StatLine[]): StatLine {
  const sum: StatLine = {};
  for (const line of lines)
    for (const [stat, value] of Object.entries(line)) sum[stat] = (sum[stat] ?? 0) + value;
  return sum;
}

/** The stats behind Sleeper's extra points per reception and first down by position. */
function withPositionStats(stats: StatLine, position: string): StatLine {
  const suffix = position.toLowerCase();
  return {
    ...stats,
    [`bonus_rec_${suffix}`]: stats["rec"] ?? 0,
    [`bonus_fd_${suffix}`]: (stats["rec_fd"] ?? 0) + (stats["rush_fd"] ?? 0),
  };
}
