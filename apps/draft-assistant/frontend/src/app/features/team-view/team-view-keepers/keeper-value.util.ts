import { LeagueRoster, SleeperDraft, SleeperDraftPick } from "../../../core/models";

export const DEFAULT_MAX_KEEPERS = 3;
export const DEFAULT_DRAFT_ROUNDS = 15;
export const MAX_KEEPERS_LIMIT = 20;

export interface KeeperRules {
  maxKeepers: number | null;
  roundsEarlier: number;
  undraftedRound: number | null;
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
  draftedRound: number | null;
}

export interface KeeperCandidate {
  playerId: string;
  fullName: string;
  position: string;
  team: string | null;
  value: number;
}

export interface KeeperEvaluation extends KeeperCandidate {
  cost: KeeperCost;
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
  curve: readonly number[];
  maxKeepers: number;
}

const clampInt = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.round(value)));

/** Sleeper `settings.type`: 0 redraft, 1 keeper, 2 dynasty. */
export function isKeeperLeague(settings: Record<string, unknown> | null | undefined): boolean {
  return Number(settings?.["type"] ?? 0) === 1;
}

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

export function selectCompletedDraft(drafts: readonly SleeperDraft[]): SleeperDraft | null {
  const complete = drafts.filter((d) => d.status === "complete");
  if (complete.length === 0) return null;
  return [...complete].sort((a, b) => (b.start_time ?? 0) - (a.start_time ?? 0))[0];
}

export function resolveDraftRounds(
  draft: SleeperDraft | null,
  rosterPositions: readonly string[] | null | undefined,
): number {
  const fromDraft = Number(draft?.settings?.["rounds"]);
  if (Number.isFinite(fromDraft) && fromDraft > 0) return Math.round(fromDraft);
  const slots = (rosterPositions ?? []).filter((s) => s !== "IR" && s !== "TAXI").length;
  return slots > 0 ? slots : DEFAULT_DRAFT_ROUNDS;
}

export function draftedRoundsByPlayer(picks: readonly SleeperDraftPick[]): Map<string, number> {
  const rounds = new Map<string, number>();
  for (const pick of picks) {
    if (!pick.player_id || !(pick.round > 0)) continue;
    const prev = rounds.get(pick.player_id);
    if (prev === undefined || pick.round < prev) rounds.set(pick.player_id, pick.round);
  }
  return rounds;
}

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

export function midRoundPickNumber(round: number, teams: number): number {
  const t = Math.max(1, Math.round(teams));
  return (Math.max(1, round) - 1) * t + Math.ceil(t / 2);
}

export function buildPickValueCurve(values: Iterable<number>): number[] {
  return [...values].filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => b - a);
}

export function pickValueAt(curve: readonly number[], pickNo: number): number {
  if (curve.length === 0) return 0;
  const index = Math.min(Math.max(1, Math.round(pickNo)), curve.length) - 1;
  return curve[index];
}

export function selectBestKeepers<T extends { playerId: string; surplus: number }>(
  candidates: readonly T[],
  n: number,
): T[] {
  return [...candidates]
    .filter((c) => c.surplus > 0)
    .sort((a, b) => b.surplus - a.surplus)
    .slice(0, Math.max(0, n));
}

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

export function totalRecommendedSurplus(rows: readonly KeeperEvaluation[]): number {
  return rows.reduce((sum, r) => (r.recommended ? sum + r.surplus : sum), 0);
}

export function rosterPlayerIds(roster: LeagueRoster): string[] {
  return [
    ...new Set([...(roster.players ?? []), ...(roster.reserve ?? []), ...(roster.taxi ?? [])]),
  ];
}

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
