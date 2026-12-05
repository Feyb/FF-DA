/**
 * Weekly Matchup Preview — pure functions (REQ-MU-*).
 *
 * - Opponent lookup from Sleeper `/league/{id}/matchups/{week}` (shared `matchup_id`).
 * - Per-player projected / actual / remaining points.
 * - Slot-by-slot pairing (both sides share league.roster_positions).
 * - Normal-approximation win probability and position-group edge summary.
 *
 * Projections themselves (Sleeper weekly projections in the league's reception scoring)
 * and the unavailable rule (`isUnavailableInjuryStatus`) are shared with Start/Sit.
 */
import { SleeperMatchupEntry } from "../models";
import { isUnavailableInjuryStatus, starterSlots } from "./start-sit.util";

/** pre = no game played yet, live = week in progress, final = week completed. */
export type MatchupPhase = "pre" | "live" | "final";

export type MatchupZeroReason = "bye" | "injury";

/** Coefficient of variation per position (SD ≈ cv × projection). */
export const POSITION_CV: Readonly<Record<string, number>> = {
  QB: 0.35,
  RB: 0.5,
  WR: 0.55,
  TE: 0.6,
  K: 0.4,
  DEF: 0.6,
};
export const DEFAULT_CV = 0.55;

/** Position groups of the edge summary, in display order. */
export const EDGE_GROUPS = ["QB", "RB", "WR", "TE", "FLEX", "K", "DEF", "IDP"] as const;
export type EdgeGroup = (typeof EDGE_GROUPS)[number];

const FLEX_SLOTS = new Set(["FLEX", "SUPER_FLEX", "WRRB_FLEX", "REC_FLEX"]);
const EMPTY_SLOT_ID = "0";
/** Below this difference (points) a row / group is a push. */
const EDGE_EPSILON = 0.05;

export interface MatchupPlayerInput {
  playerId: string;
  fullName: string;
  position: string;
  team: string | null;
  injuryStatus: string | null;
  onBye: boolean;
  /** Sleeper projection in league reception scoring; null = none. */
  projection: number | null;
  /** Actual points from the matchup entry (`players_points`); null = none. */
  actual: number | null;
}

export interface MatchupPlayerLine {
  playerId: string;
  fullName: string;
  position: string;
  team: string | null;
  injuryStatus: string | null;
  /** Projection used (0 when on bye / unavailable / no projection). */
  projected: number;
  /** Actual points; null before the week started. */
  actual: number | null;
  /** Projected points still to come (0 once the player is considered played). */
  remaining: number;
  /** actual + remaining (pre: projection; final: actual). */
  expected: number;
  zeroReason: MatchupZeroReason | null;
}

export interface MatchupSlotRow {
  slot: string;
  mine: MatchupPlayerLine | null;
  theirs: MatchupPlayerLine | null;
  /** Expected-points difference (mine − theirs). */
  diff: number;
  edge: "mine" | "theirs" | "even";
}

export interface MatchupSideTotals {
  /** Actual points so far (null pre-game). */
  actual: number | null;
  /** Sum of the starters' projections. */
  projected: number;
  /** Mean of the final score: actual + remaining projection (pre: projection). */
  mean: number;
  /** Standard deviation of the final score (remaining players only). */
  sd: number;
}

export interface EdgeGroupSummary {
  group: EdgeGroup;
  mine: number;
  theirs: number;
  diff: number;
  edge: "mine" | "theirs" | "even";
}

/** The opponent entry for `rosterId` (same non-null matchup_id), or null (bye / eliminated). */
export function findOpponentEntry(
  entries: readonly SleeperMatchupEntry[],
  rosterId: number,
): { mine: SleeperMatchupEntry; theirs: SleeperMatchupEntry } | null {
  const mine = entries.find((e) => e.roster_id === rosterId);
  if (!mine || mine.matchup_id == null) return null;
  const theirs = entries.find((e) => e.roster_id !== rosterId && e.matchup_id === mine.matchup_id);
  return theirs ? { mine, theirs } : null;
}

/**
 * Phase of a week. Weeks before the current one are final; later weeks have not started.
 * The current week is live as soon as any roster in the league has points.
 * In the post-season every regular-season week is final.
 */
export function matchupPhase(
  week: number,
  currentWeek: number,
  seasonType: string,
  entries: readonly SleeperMatchupEntry[],
): MatchupPhase {
  if (seasonType === "post") return "final";
  if (week < currentWeek) return "final";
  if (week > currentWeek) return "pre";
  return entries.some((e) => (e.points ?? 0) !== 0) ? "live" : "pre";
}

/**
 * Score one starter for the phase.
 * Live limitation: Sleeper's public API has no per-game status, so a player with 0 actual
 * points in a live week is treated as not yet played (remaining = projection).
 */
export function scoreMatchupPlayer(
  input: MatchupPlayerInput,
  phase: MatchupPhase,
): MatchupPlayerLine {
  const zeroReason: MatchupZeroReason | null = input.onBye
    ? "bye"
    : isUnavailableInjuryStatus(input.injuryStatus)
      ? "injury"
      : null;
  const projected =
    zeroReason || input.projection == null || !Number.isFinite(input.projection)
      ? 0
      : input.projection;
  const actualRaw = input.actual != null && Number.isFinite(input.actual) ? input.actual : 0;

  let actual: number | null;
  let remaining: number;
  if (phase === "pre") {
    actual = null;
    remaining = projected;
  } else if (phase === "final") {
    actual = actualRaw;
    remaining = 0;
  } else {
    actual = actualRaw;
    remaining = actualRaw === 0 ? projected : 0;
  }
  return {
    playerId: input.playerId,
    fullName: input.fullName,
    position: input.position,
    team: input.team,
    injuryStatus: input.injuryStatus,
    projected: round2(projected),
    actual: actual === null ? null : round2(actual),
    remaining: round2(remaining),
    expected: round2((actual ?? 0) + remaining),
    zeroReason,
  };
}

/** Starter ids of a matchup entry aligned with the league's starter slots (null = empty). */
export function alignStarters(
  rosterPositions: readonly string[],
  starters: readonly (string | null)[] | null | undefined,
): { slots: string[]; ids: (string | null)[] } {
  const slots = starterSlots(rosterPositions);
  const ids = slots.map((_, i) => {
    const id = starters?.[i];
    return id && id !== EMPTY_SLOT_ID ? id : null;
  });
  return { slots, ids };
}

/** Pair both lineups slot by slot (same slot order for both sides). */
export function pairSlots(
  slots: readonly string[],
  mine: readonly (MatchupPlayerLine | null)[],
  theirs: readonly (MatchupPlayerLine | null)[],
): MatchupSlotRow[] {
  return slots.map((slot, i) => {
    const m = mine[i] ?? null;
    const t = theirs[i] ?? null;
    const diff = round2((m?.expected ?? 0) - (t?.expected ?? 0));
    return { slot, mine: m, theirs: t, diff, edge: edgeOf(diff) };
  });
}

export function positionCv(position: string): number {
  return POSITION_CV[position] ?? DEFAULT_CV;
}

/** Team SD = sqrt(Σ (cv_pos × remaining_i)²) — only players still to play add variance. */
export function teamStdDev(lines: readonly (MatchupPlayerLine | null)[]): number {
  let variance = 0;
  for (const line of lines) {
    if (!line) continue;
    const sd = positionCv(line.position) * line.remaining;
    variance += sd * sd;
  }
  return Math.sqrt(variance);
}

/**
 * Totals for one side. `entryPoints` = the matchup entry's team `points` (authoritative
 * actual total when present; else the starters' actual points are summed).
 */
export function sideTotals(
  lines: readonly (MatchupPlayerLine | null)[],
  phase: MatchupPhase,
  entryPoints: number | null | undefined,
): MatchupSideTotals {
  const present = lines.filter((l): l is MatchupPlayerLine => !!l);
  const projected = round2(present.reduce((s, l) => s + l.projected, 0));
  const remaining = present.reduce((s, l) => s + l.remaining, 0);
  const actual =
    phase === "pre"
      ? null
      : round2(
          entryPoints != null && Number.isFinite(entryPoints)
            ? entryPoints
            : present.reduce((s, l) => s + (l.actual ?? 0), 0),
        );
  return {
    actual,
    projected,
    mean: round2((actual ?? 0) + remaining),
    sd: teamStdDev(present),
  };
}

/**
 * Standard normal CDF Φ(x). Abramowitz & Stegun 7.1.26 erf approximation
 * (absolute error < 1.5e-7).
 */
export function normalCdf(x: number): number {
  if (!Number.isFinite(x)) return x > 0 ? 1 : 0;
  if (x === 0) return 0.5; // exact (the approximation is off by ~5e-10 here)
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const poly =
    t *
    (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-z * z);
  return x >= 0 ? 0.5 * (1 + erf) : 0.5 * (1 - erf);
}

/**
 * P(A beats B) = Φ((meanA − meanB) / sqrt(sdA² + sdB²)).
 * Zero total variance: 1 / 0 by the sign of the difference, 0.5 for a tie.
 */
export function winProbability(meanA: number, sdA: number, meanB: number, sdB: number): number {
  const diff = meanA - meanB;
  const sd = Math.sqrt(sdA * sdA + sdB * sdB);
  if (!(sd > 0)) {
    if (Math.abs(diff) < 1e-9) return 0.5;
    return diff > 0 ? 1 : 0;
  }
  return normalCdf(diff / sd);
}

/** Edge-summary group of a lineup slot. */
export function slotGroup(slot: string): EdgeGroup {
  if (slot === "QB" || slot === "RB" || slot === "WR" || slot === "TE") return slot;
  if (FLEX_SLOTS.has(slot)) return "FLEX";
  if (slot === "K") return "K";
  if (slot === "DEF") return "DEF";
  return "IDP";
}

/** Expected points per position group (by slot) for both sides; only groups present. */
export function edgeSummary(rows: readonly MatchupSlotRow[]): EdgeGroupSummary[] {
  const sums = new Map<EdgeGroup, { mine: number; theirs: number }>();
  for (const row of rows) {
    const group = slotGroup(row.slot);
    const acc = sums.get(group) ?? { mine: 0, theirs: 0 };
    acc.mine += row.mine?.expected ?? 0;
    acc.theirs += row.theirs?.expected ?? 0;
    sums.set(group, acc);
  }
  return EDGE_GROUPS.filter((g) => sums.has(g)).map((group) => {
    const { mine, theirs } = sums.get(group)!;
    const diff = round2(mine - theirs);
    return { group, mine: round2(mine), theirs: round2(theirs), diff, edge: edgeOf(diff) };
  });
}

function edgeOf(diff: number): "mine" | "theirs" | "even" {
  if (diff > EDGE_EPSILON) return "mine";
  if (diff < -EDGE_EPSILON) return "theirs";
  return "even";
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
