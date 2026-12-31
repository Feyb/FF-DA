import { SleeperMatchupEntry } from "../models";
import { isUnavailableInjuryStatus, starterSlots } from "./start-sit.util";

export type MatchupPhase = "pre" | "live" | "final";

export type MatchupZeroReason = "bye" | "injury";

export const POSITION_CV: Readonly<Record<string, number>> = {
  QB: 0.35,
  RB: 0.5,
  WR: 0.55,
  TE: 0.6,
  K: 0.4,
  DEF: 0.6,
};
export const DEFAULT_CV = 0.55;

export const EDGE_GROUPS = ["QB", "RB", "WR", "TE", "FLEX", "K", "DEF", "IDP"] as const;
export type EdgeGroup = (typeof EDGE_GROUPS)[number];

const FLEX_SLOTS = new Set(["FLEX", "SUPER_FLEX", "WRRB_FLEX", "REC_FLEX"]);
const EMPTY_SLOT_ID = "0";
const EDGE_EPSILON = 0.05;

export interface MatchupPlayerInput {
  playerId: string;
  fullName: string;
  position: string;
  team: string | null;
  injuryStatus: string | null;
  onBye: boolean;
  projection: number | null;
  actual: number | null;
}

export interface MatchupPlayerLine {
  playerId: string;
  fullName: string;
  position: string;
  team: string | null;
  injuryStatus: string | null;
  projected: number;
  actual: number | null;
  remaining: number;
  expected: number;
  zeroReason: MatchupZeroReason | null;
}

export interface MatchupSlotRow {
  slot: string;
  mine: MatchupPlayerLine | null;
  theirs: MatchupPlayerLine | null;
  diff: number;
  edge: "mine" | "theirs" | "even";
}

export interface MatchupSideTotals {
  actual: number | null;
  projected: number;
  mean: number;
  sd: number;
}

export interface EdgeGroupSummary {
  group: EdgeGroup;
  mine: number;
  theirs: number;
  diff: number;
  edge: "mine" | "theirs" | "even";
}

export function findOpponentEntry(
  entries: readonly SleeperMatchupEntry[],
  rosterId: number,
): { mine: SleeperMatchupEntry; theirs: SleeperMatchupEntry } | null {
  const mine = entries.find((e) => e.roster_id === rosterId);
  if (!mine || mine.matchup_id == null) return null;
  const theirs = entries.find((e) => e.roster_id !== rosterId && e.matchup_id === mine.matchup_id);
  return theirs ? { mine, theirs } : null;
}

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
 * Sleeper's public API has no per-game status, so a player with 0 actual points in a live week
 * counts as not yet played.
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

/** Only players still to play add variance. */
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
 * The entry's team points are the authoritative total, so they win over the sum of the starters.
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

/** Abramowitz & Stegun 7.1.26 (absolute error below 1.5e-7). */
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

export function winProbability(meanA: number, sdA: number, meanB: number, sdB: number): number {
  const diff = meanA - meanB;
  const sd = Math.sqrt(sdA * sdA + sdB * sdB);
  if (!(sd > 0)) {
    if (Math.abs(diff) < 1e-9) return 0.5;
    return diff > 0 ? 1 : 0;
  }
  return normalCdf(diff / sd);
}

export function slotGroup(slot: string): EdgeGroup {
  if (slot === "QB" || slot === "RB" || slot === "WR" || slot === "TE") return slot;
  if (FLEX_SLOTS.has(slot)) return "FLEX";
  if (slot === "K") return "K";
  if (slot === "DEF") return "DEF";
  return "IDP";
}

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
