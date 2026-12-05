/**
 * Keeper Value Calculator — pure logic (REQ-KP-*).
 *
 * Keeper cost = the draft round a keeper occupies; its cost value is the
 * consensus value you would expect at a mid-round pick of that round.
 * Surplus = player value − cost value. All values are on the 0–100
 * consensus BaseValue scale (ConsensusAggregatorService).
 */

import { LeagueRoster, SleeperDraft, SleeperDraftPick } from "../../../core/models";

/** Fallback when the league has no `settings.max_keepers` (REQ-KP-02). */
export const DEFAULT_MAX_KEEPERS = 3;
/** Fallback draft length when neither the draft nor the league says (REQ-KP-04). */
export const DEFAULT_DRAFT_ROUNDS = 15;
export const MAX_KEEPERS_LIMIT = 20;

/** User-editable keeper rules, persisted per league (REQ-KP-05). */
export interface KeeperRules {
  /** Keepers per team; null = league `settings.max_keepers` (or 3). */
  maxKeepers: number | null;
  /** Rounds earlier the keeper costs per year kept (0 = same round). */
  roundsEarlier: number;
  /** Round charged for players not drafted in the source draft; null = last round. */
  undraftedRound: number | null;
  /** Manual cost round per player id. */
  overrides: Record<string, number>;
}

export const DEFAULT_KEEPER_RULES: KeeperRules = {
  maxKeepers: null,
  roundsEarlier: 0,
  undraftedRound: null,
  overrides: {},
};

export type KeeperCostSource = "drafted" | "undrafted" | "override";

export interface KeeperCost {
  round: number;
  source: KeeperCostSource;
  /** Round the player was taken in the source draft (null = undrafted). */
  draftedRound: number | null;
}

export interface KeeperCandidate {
  playerId: string;
  fullName: string;
  position: string;
  team: string | null;
  /** Consensus BaseValue 0–100 (0 = no source ranks the player). */
  value: number;
}

export interface KeeperEvaluation extends KeeperCandidate {
  cost: KeeperCost;
  /** Overall pick number used for the cost value. */
  pickNo: number;
  pickValue: number;
  surplus: number;
  recommended: boolean;
}

export interface KeeperEvaluationContext {
  draftedRounds: ReadonlyMap<string, number>;
  rules: KeeperRules;
  totalRounds: number;
  teams: number;
  /** Pick value curve from {@link buildPickValueCurve}. */
  curve: readonly number[];
  maxKeepers: number;
}

const clampInt = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.round(value)));

/** Sleeper `settings.type`: 0 redraft, 1 keeper, 2 dynasty (REQ-KP-01). */
export function isKeeperLeague(settings: Record<string, unknown> | null | undefined): boolean {
  return Number(settings?.["type"] ?? 0) === 1;
}

/** Keepers per team: user override, else `settings.max_keepers` (> 0), else 3 (REQ-KP-02). */
export function resolveMaxKeepers(
  settings: Record<string, unknown> | null | undefined,
  override: number | null | undefined,
): number {
  if (override != null && Number.isFinite(override)) {
    return clampInt(override, 1, MAX_KEEPERS_LIMIT);
  }
  const fromLeague = Number(settings?.["max_keepers"]);
  return Number.isFinite(fromLeague) && fromLeague > 0
    ? clampInt(fromLeague, 1, MAX_KEEPERS_LIMIT)
    : DEFAULT_MAX_KEEPERS;
}

/**
 * Draft whose rounds set keeper costs: the most recent completed draft
 * (by `start_time`), else null (REQ-KP-03).
 */
export function selectCompletedDraft(drafts: readonly SleeperDraft[]): SleeperDraft | null {
  const complete = drafts.filter((d) => d.status === "complete");
  if (complete.length === 0) return null;
  return [...complete].sort((a, b) => (b.start_time ?? 0) - (a.start_time ?? 0))[0];
}

/** Rounds in a draft: `settings.rounds`, else non-IR/TAXI roster slots, else 15 (REQ-KP-04). */
export function resolveDraftRounds(
  draft: SleeperDraft | null,
  rosterPositions: readonly string[] | null | undefined,
): number {
  const fromDraft = Number(draft?.settings?.["rounds"]);
  if (Number.isFinite(fromDraft) && fromDraft > 0) return Math.round(fromDraft);
  const slots = (rosterPositions ?? []).filter((s) => s !== "IR" && s !== "TAXI").length;
  return slots > 0 ? slots : DEFAULT_DRAFT_ROUNDS;
}

/** Player id → round drafted (earliest round if a player appears twice). */
export function draftedRoundsByPlayer(picks: readonly SleeperDraftPick[]): Map<string, number> {
  const rounds = new Map<string, number>();
  for (const pick of picks) {
    if (!pick.player_id || !(pick.round > 0)) continue;
    const prev = rounds.get(pick.player_id);
    if (prev === undefined || pick.round < prev) rounds.set(pick.player_id, pick.round);
  }
  return rounds;
}

/**
 * Keeper cost round (REQ-KP-04): manual override → drafted round − roundsEarlier
 * → undrafted round (default last round). Always clamped to 1…totalRounds.
 */
export function resolveKeeperCost(
  playerId: string,
  draftedRounds: ReadonlyMap<string, number>,
  rules: KeeperRules,
  totalRounds: number,
): KeeperCost {
  const last = Math.max(1, Math.round(totalRounds));
  const drafted = draftedRounds.get(playerId) ?? null;
  const override = rules.overrides[playerId];
  if (override != null && Number.isFinite(override)) {
    return { round: clampInt(override, 1, last), source: "override", draftedRound: drafted };
  }
  if (drafted !== null) {
    return {
      round: clampInt(drafted - Math.max(0, rules.roundsEarlier), 1, last),
      source: "drafted",
      draftedRound: drafted,
    };
  }
  return {
    round: clampInt(rules.undraftedRound ?? last, 1, last),
    source: "undrafted",
    draftedRound: null,
  };
}

/** Overall pick number of a mid-round pick: (round − 1) × teams + ceil(teams / 2) (REQ-KP-06). */
export function midRoundPickNumber(round: number, teams: number): number {
  const t = Math.max(1, Math.round(teams));
  return (Math.max(1, round) - 1) * t + Math.ceil(t / 2);
}

/** Consensus values of the player pool, best first (the expected value at each overall pick). */
export function buildPickValueCurve(values: Iterable<number>): number[] {
  return [...values].filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => b - a);
}

/** Expected value at overall pick `pickNo`; past the end of the pool → last value (0 if empty). */
export function pickValueAt(curve: readonly number[], pickNo: number): number {
  if (curve.length === 0) return 0;
  const index = Math.min(Math.max(1, Math.round(pickNo)), curve.length) - 1;
  return curve[index];
}

/** The best `n` keepers: highest surplus first, only surplus > 0 (REQ-KP-07). */
export function selectBestKeepers<T extends { playerId: string; surplus: number }>(
  candidates: readonly T[],
  n: number,
): T[] {
  return [...candidates]
    .filter((c) => c.surplus > 0)
    .sort((a, b) => b.surplus - a.surplus)
    .slice(0, Math.max(0, n));
}

/** Evaluate every candidate, sorted by surplus (desc, ties → value desc, then name). */
export function evaluateKeepers(
  candidates: readonly KeeperCandidate[],
  ctx: KeeperEvaluationContext,
): KeeperEvaluation[] {
  const rows = candidates.map((c) => {
    const cost = resolveKeeperCost(c.playerId, ctx.draftedRounds, ctx.rules, ctx.totalRounds);
    const pickNo = midRoundPickNumber(cost.round, ctx.teams);
    const pickValue = pickValueAt(ctx.curve, pickNo);
    return { ...c, cost, pickNo, pickValue, surplus: c.value - pickValue, recommended: false };
  });
  rows.sort(
    (a, b) => b.surplus - a.surplus || b.value - a.value || a.fullName.localeCompare(b.fullName),
  );
  const best = new Set(selectBestKeepers(rows, ctx.maxKeepers).map((r) => r.playerId));
  return rows.map((r) => (best.has(r.playerId) ? { ...r, recommended: true } : r));
}

/** Σ surplus of the recommended keepers. */
export function totalRecommendedSurplus(rows: readonly KeeperEvaluation[]): number {
  return rows.reduce((sum, r) => (r.recommended ? sum + r.surplus : sum), 0);
}

/** All player ids on a roster (players ∪ reserve ∪ taxi), deduplicated. */
export function rosterPlayerIds(roster: LeagueRoster): string[] {
  return [
    ...new Set([...(roster.players ?? []), ...(roster.reserve ?? []), ...(roster.taxi ?? [])]),
  ];
}

/** Parse persisted rules defensively (unknown shape from localStorage). */
export function sanitizeKeeperRules(raw: unknown): KeeperRules {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_KEEPER_RULES, overrides: {} };
  const r = raw as Partial<Record<keyof KeeperRules, unknown>>;
  const num = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;
  const overrides: Record<string, number> = {};
  if (r.overrides && typeof r.overrides === "object") {
    for (const [id, v] of Object.entries(r.overrides as Record<string, unknown>)) {
      const n = num(v);
      if (n !== null && n >= 1) overrides[id] = Math.round(n);
    }
  }
  const maxKeepers = num(r.maxKeepers);
  const undraftedRound = num(r.undraftedRound);
  return {
    maxKeepers: maxKeepers !== null && maxKeepers >= 1 ? Math.round(maxKeepers) : null,
    roundsEarlier: Math.max(0, Math.round(num(r.roundsEarlier) ?? 0)),
    undraftedRound:
      undraftedRound !== null && undraftedRound >= 1 ? Math.round(undraftedRound) : null,
    overrides,
  };
}
