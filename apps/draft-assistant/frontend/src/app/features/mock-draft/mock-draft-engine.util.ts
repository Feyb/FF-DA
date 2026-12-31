/**
 * Pure, deterministic logic for the Mock Draft Simulator (REQ-MD-*).
 * No Angular, no I/O — everything here is unit-tested.
 */
import { estimateSigma } from "../../core/utils/survival.util";
import type { DraftPlayerRow } from "../../core/models";
import type { DraftMode } from "../draft/config/mode-weights";

export type MockFormat = "1qb" | "sf";
export type MockSpeed = "instant" | "fast" | "normal";
export type MockPosition = "QB" | "RB" | "WR" | "TE";

export interface MockDraftSettings {
  teams: number;
  /** 1-based draft slot of the user; null = random at start. */
  userSlot: number | null;
  rounds: number;
  format: MockFormat;
  mode: DraftMode;
  speed: MockSpeed;
}

export interface MockPick {
  pickNo: number;
  round: number;
  /** 1-based draft slot (team) that made the pick. */
  slot: number;
  playerId: string;
  isUser: boolean;
}

export const MOCK_MIN_TEAMS = 8;
export const MOCK_MAX_TEAMS = 14;
export const MOCK_MIN_ROUNDS = 1;
export const MOCK_MAX_ROUNDS = 40;
export const MOCK_DEFAULT_TEAMS = 12;
export const MOCK_DEFAULT_ROUNDS = 15;
/** Number of top-ADP available players a CPU samples from (REQ-MD-11). */
export const CPU_CANDIDATE_POOL = 10;
/** Delay in ms between animated CPU picks per speed (REQ-MD-15). */
export const SPEED_DELAY_MS: Record<MockSpeed, number> = { instant: 0, fast: 120, normal: 600 };

const POSITIONS: MockPosition[] = ["QB", "RB", "WR", "TE"];
const VALID_MODES: DraftMode[] = ["startup", "rookie", "redraft"];
const VALID_SPEEDS: MockSpeed[] = ["instant", "fast", "normal"];

// ── RNG ──────────────────────────────────────────────────────────────────────

/** mulberry32 — small, fast, seedable PRNG returning floats in [0, 1). */
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Derive a per-pick seed so re-simulating the same pick (after undo) is reproducible. */
export function mixSeed(seed: number, n: number): number {
  let h = (seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

// ── Settings ─────────────────────────────────────────────────────────────────

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(min, Math.min(max, n));
}

/** Merge persisted/partial settings over defaults and clamp every field to its valid range. */
export function normalizeSettings(
  partial: Partial<MockDraftSettings> | null | undefined,
  defaults: MockDraftSettings,
): MockDraftSettings {
  const p = partial ?? {};
  const teams = clampInt(p.teams, MOCK_MIN_TEAMS, MOCK_MAX_TEAMS, defaults.teams);
  const userSlot =
    p.userSlot === null
      ? null
      : p.userSlot === undefined
        ? defaults.userSlot === null
          ? null
          : clampInt(defaults.userSlot, 1, teams, 1)
        : clampInt(p.userSlot, 1, teams, 1);
  return {
    teams,
    userSlot,
    rounds: clampInt(p.rounds, MOCK_MIN_ROUNDS, MOCK_MAX_ROUNDS, defaults.rounds),
    format: p.format === "1qb" || p.format === "sf" ? p.format : defaults.format,
    mode: VALID_MODES.includes(p.mode as DraftMode) ? (p.mode as DraftMode) : defaults.mode,
    speed: VALID_SPEEDS.includes(p.speed as MockSpeed) ? (p.speed as MockSpeed) : defaults.speed,
  };
}

/** Defaults derived from the selected Sleeper league, if any (REQ-MD-03). */
export function defaultSettingsFromLeague(
  league: { total_rosters?: number; roster_positions?: string[] } | null,
): MockDraftSettings {
  const rosterPositions = league?.roster_positions ?? [];
  return {
    teams: clampInt(league?.total_rosters, MOCK_MIN_TEAMS, MOCK_MAX_TEAMS, MOCK_DEFAULT_TEAMS),
    userSlot: null,
    rounds:
      rosterPositions.length > 0
        ? clampInt(rosterPositions.length, MOCK_MIN_ROUNDS, MOCK_MAX_ROUNDS, MOCK_DEFAULT_ROUNDS)
        : MOCK_DEFAULT_ROUNDS,
    format: rosterPositions.includes("SUPER_FLEX") ? "sf" : "1qb",
    mode: "startup",
    speed: "fast",
  };
}

// ── Draft order ──────────────────────────────────────────────────────────────

/** Rookie drafts are linear; startup and redraft are snake (REQ-MD-04). */
export function isSnakeMode(mode: DraftMode): boolean {
  return mode !== "rookie";
}

export function roundForPick(pickNo: number, teams: number): number {
  return Math.floor((pickNo - 1) / teams) + 1;
}

/** 1-based slot on the clock at `pickNo`. */
export function slotForPick(pickNo: number, teams: number, snake: boolean): number {
  const round = roundForPick(pickNo, teams);
  const pickInRound = ((pickNo - 1) % teams) + 1;
  return snake && round % 2 === 0 ? teams - pickInRound + 1 : pickInRound;
}

/** First pick number ≥ `fromPickNo` owned by `slot`, or null when the draft ends first. */
export function nextPickForSlot(
  fromPickNo: number,
  slot: number,
  teams: number,
  snake: boolean,
  totalPicks: number,
): number | null {
  for (let n = Math.max(1, fromPickNo); n <= totalPicks; n++) {
    if (slotForPick(n, teams, snake) === slot) return n;
  }
  return null;
}

// ── Player pool / market ranks ───────────────────────────────────────────────

/** Market ordering key per mode (lower = drafted earlier). Null = not draftable. */
export function marketKey(
  row: DraftPlayerRow,
  mode: DraftMode,
  redraftRank: number | null = null,
): number | null {
  const chain =
    mode === "rookie"
      ? [row.flockRookieRank, row.ktcRank, row.fpAdpRank, row.averageRank]
      : mode === "redraft"
        ? // KTC, Flock and FantasyPros are dynasty rankings and do not count here.
          [row.adpMean, redraftRank]
        : [row.fpAdpRank, row.ktcRank, row.averageRank, row.adpMean];
  for (const v of chain) {
    if (v !== null && v !== undefined && Number.isFinite(v)) return v;
  }
  return null;
}

/**
 * The players a mock draft offers, in market order: rookies only in rookie mode,
 * ordered by market key (REQ-MD-06). CPU drafters use the place in this list as ADP.
 */
export function buildMarketPool(
  rows: readonly DraftPlayerRow[],
  mode: DraftMode,
): DraftPlayerRow[] {
  const redraftRank = new Map(
    rows
      .filter((r) => r.fantasyCalcValue !== null)
      .sort((a, b) => b.fantasyCalcValue! - a.fantasyCalcValue!)
      .map((r, i) => [r.playerId, i + 1]),
  );
  return rows
    .filter((r) => mode !== "rookie" || r.rookie)
    .map((r) => ({ row: r, key: marketKey(r, mode, redraftRank.get(r.playerId) ?? null) }))
    .filter((x): x is { row: DraftPlayerRow; key: number } => x.key !== null)
    .sort((a, b) => a.key - b.key || a.row.sleeperRank - b.row.sleeperRank)
    .map((x) => x.row);
}

// ── Roster template / needs ──────────────────────────────────────────────────

/** Starter slots (no BN/IR) used for roster needs. League slots win when the format matches. */
export function starterTemplate(format: MockFormat, leagueRosterPositions?: string[]): string[] {
  const league = (leagueRosterPositions ?? []).filter((s) => s !== "BN" && s !== "IR");
  const leagueIsSf = league.includes("SUPER_FLEX");
  if (league.length > 0 && leagueIsSf === (format === "sf")) return league;
  const base = ["QB", "RB", "RB", "WR", "WR", "WR", "TE", "FLEX", "FLEX"];
  return format === "sf" ? [...base, "SUPER_FLEX"] : base;
}

export function countSlots(template: readonly string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of template) out[s] = (out[s] ?? 0) + 1;
  return out;
}

export function countPositions(positions: readonly string[]): Record<MockPosition, number> {
  const out: Record<MockPosition, number> = { QB: 0, RB: 0, WR: 0, TE: 0 };
  for (const p of positions) if (p in out) out[p as MockPosition]++;
  return out;
}

/** Number of dedicated (non-flex) starter slots still empty. */
export function unfilledStarterSlots(
  counts: Record<MockPosition, number>,
  slots: Record<string, number>,
): number {
  return POSITIONS.reduce((sum, p) => sum + Math.max(0, (slots[p] ?? 0) - counts[p]), 0);
}

/**
 * Roster-need factor for a CPU considering a player at `pos` (REQ-MD-12):
 * boost empty starter slots, mildly boost open FLEX/SUPER_FLEX, penalise early
 * surplus QBs in 1QB and surplus TEs, and force starters when picks run out.
 */
export function cpuNeedFactor(
  pos: MockPosition,
  counts: Record<MockPosition, number>,
  slots: Record<string, number>,
  format: MockFormat,
  picksLeftIncludingThis: number,
): number {
  const have = counts[pos];
  const starters = slots[pos] ?? 0;
  let f: number;
  if (have < starters) {
    f = 1.35;
  } else {
    const surplus = (p: MockPosition): number => Math.max(0, counts[p] - (slots[p] ?? 0));
    const flexOpen = (slots["FLEX"] ?? 0) - (surplus("RB") + surplus("WR") + surplus("TE"));
    const sfOpen = (slots["SUPER_FLEX"] ?? 0) - Math.max(0, surplus("QB") + Math.max(0, -flexOpen));
    if (pos === "QB") {
      f =
        format === "sf" && sfOpen > 0
          ? 1.25
          : format === "1qb"
            ? 0.15 ** (have - starters + 1)
            : 0.6;
    } else if (pos === "TE") {
      f = have - starters >= 1 ? 0.2 : 0.5;
    } else {
      f = flexOpen > 0 ? 1.1 : 1;
    }
    if (have >= starters + 3) f *= 0.4;
  }
  const fillsStarter = have < starters;
  if (!fillsStarter && unfilledStarterSlots(counts, slots) >= picksLeftIncludingThis) {
    f *= 0.02;
  }
  return f;
}

/** Weight from ADP proximity: players at/past their market rank ≈ 1, later ones decay as a Normal. */
export function adpProximityWeight(marketRank: number, pickNo: number, sigma: number): number {
  const delta = marketRank - pickNo;
  if (delta <= 0) return 1;
  const s = sigma > 0 ? sigma : 1;
  return Math.exp(-0.5 * (delta / s) ** 2);
}

export interface CpuPickContext {
  pickNo: number;
  counts: Record<MockPosition, number>;
  slots: Record<string, number>;
  format: MockFormat;
  picksLeftIncludingThis: number;
}

/**
 * CPU pick (REQ-MD-11/12/13): sample from the top-N available by market rank,
 * weighted by ADP proximity × roster need. `available` must be market-ordered.
 */
export function chooseCpuPick(
  available: readonly { playerId: string; position: string; marketRank: number }[],
  ctx: CpuPickContext,
  rng: () => number,
): string | null {
  const candidates = available.slice(0, CPU_CANDIDATE_POOL);
  if (candidates.length === 0) return null;
  const sigma = estimateSigma(ctx.pickNo);
  const weights = candidates.map((c) => {
    const need = cpuNeedFactor(
      c.position as MockPosition,
      ctx.counts,
      ctx.slots,
      ctx.format,
      ctx.picksLeftIncludingThis,
    );
    return Math.max(1e-9, adpProximityWeight(c.marketRank, ctx.pickNo, sigma) * need);
  });
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < candidates.length; i++) {
    r -= weights[i];
    if (r <= 0) return candidates[i].playerId;
  }
  return candidates[candidates.length - 1].playerId;
}

// ── Undo ─────────────────────────────────────────────────────────────────────

/** Remove the user's last pick and every pick after it (REQ-MD-16). */
export function undoLastUserPick(picks: readonly MockPick[]): MockPick[] {
  for (let i = picks.length - 1; i >= 0; i--) {
    if (picks[i].isUser) return picks.slice(0, i);
  }
  return [...picks];
}

// ── Grades ───────────────────────────────────────────────────────────────────

export interface TeamGrade {
  slot: number;
  value: number;
  /** value / league average. */
  ratio: number;
  grade: string;
}

const GRADE_SCALE: [number, string][] = [
  [1.12, "A+"],
  [1.06, "A"],
  [1.02, "B+"],
  [0.98, "B"],
  [0.94, "C+"],
  [0.88, "C"],
];

export function letterGrade(ratio: number): string {
  for (const [min, g] of GRADE_SCALE) if (ratio >= min) return g;
  return "D";
}

/** Grade each team by drafted value sum vs. league average (REQ-MD-19). */
export function gradeTeams(valueBySlot: readonly number[]): TeamGrade[] {
  const avg =
    valueBySlot.length > 0 ? valueBySlot.reduce((a, b) => a + b, 0) / valueBySlot.length : 0;
  return valueBySlot.map((value, i) => {
    const ratio = avg > 0 ? value / avg : 1;
    return { slot: i + 1, value, ratio, grade: letterGrade(ratio) };
  });
}
