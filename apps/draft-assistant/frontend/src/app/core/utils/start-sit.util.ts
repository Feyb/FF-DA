/**
 * Start/Sit lineup optimizer — pure scoring + lineup assignment functions.
 *
 * REQ-SS-02: weekly score from projected stats (half-PPR, 6-pt pass TD).
 * REQ-SS-03: injured (Out/IR/PUP/Doubtful/Sus) or bye players score 0.
 * REQ-SS-04: fill starter slots most-restrictive first; K/DEF/IDP are kept as-is.
 * REQ-SS-05: compare with the user's actual starters → swaps + totals.
 */

/** Scoring weights keyed by Sleeper stat keys (same keys as league.scoring_settings). */
export type ScoringWeights = Readonly<Record<string, number>>;

/** Half-PPR, 6-point passing TD. */
export const HALF_PPR_6PT_PASS_TD: ScoringWeights = {
  pass_yd: 0.04,
  pass_td: 6,
  pass_int: -2,
  pass_2pt: 2,
  rush_yd: 0.1,
  rush_td: 6,
  rush_2pt: 2,
  rec: 0.5,
  rec_yd: 0.1,
  rec_td: 6,
  rec_2pt: 2,
  fum_lost: -2,
};

/** Fallback total Sleeper ships pre-computed (uses Sleeper's default 4-pt pass TD). */
const PRECOMPUTED_HALF_PPR_KEY = "pts_half_ppr";

/** Injury designations that zero a player's weekly score. */
const INACTIVE_INJURY_STATUSES = new Set(["out", "ir", "pup", "doubtful", "sus"]);

/** Slot → eligible positions. Slots not listed (K, DEF, IDP_*, DL, LB, DB, …) are not optimized. */
const SLOT_ELIGIBILITY: Readonly<Record<string, readonly string[]>> = {
  QB: ["QB"],
  RB: ["RB"],
  WR: ["WR"],
  TE: ["TE"],
  WRRB_FLEX: ["RB", "WR"],
  REC_FLEX: ["WR", "TE"],
  FLEX: ["RB", "WR", "TE"],
  SUPER_FLEX: ["QB", "RB", "WR", "TE"],
};

/** roster_positions entries that are not starter slots. */
const NON_STARTER_SLOTS = new Set(["BN", "IR", "TAXI"]);

/** Placeholder Sleeper uses in `roster.starters` for an empty slot. */
const EMPTY_SLOT_ID = "0";

const EPSILON = 1e-9;

export type ZeroReason = "bye" | "injury";

export interface StartSitCandidate {
  playerId: string;
  fullName: string;
  position: string;
  team: string | null;
  injuryStatus: string | null;
  onBye: boolean;
  /** Projected points (or fallback value); null = no data for this week. */
  rawScore: number | null;
}

export interface ScoredStartSitPlayer extends StartSitCandidate {
  /** Score used by the optimizer (0 when on bye / inactive / no data). */
  score: number;
  zeroReason: ZeroReason | null;
}

export interface LineupSlotAssignment {
  slot: string;
  /** False for K / DEF / IDP slots — shown, never re-assigned. */
  optimizable: boolean;
  player: ScoredStartSitPlayer | null;
}

export interface StartSitSwap {
  start: ScoredStartSitPlayer;
  /** Null when the start fills an empty slot. */
  sit: ScoredStartSitPlayer | null;
  gain: number;
}

export interface StartSitPlan {
  current: LineupSlotAssignment[];
  optimal: LineupSlotAssignment[];
  currentTotal: number;
  optimalTotal: number;
  gain: number;
  swaps: StartSitSwap[];
  /** Players in the current lineup who are on bye or inactive. */
  flaggedStarters: ScoredStartSitPlayer[];
}

/** Score a Sleeper projected-stats object. Returns null when nothing usable is present. */
export function scoreProjectedStats(
  stats: Readonly<Record<string, unknown>> | null | undefined,
  weights: ScoringWeights = HALF_PPR_6PT_PASS_TD,
): number | null {
  if (!stats) return null;
  let total = 0;
  let found = false;
  for (const [key, weight] of Object.entries(weights)) {
    const value = stats[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      total += value * weight;
      found = true;
    }
  }
  if (found) return round2(total);
  const precomputed = stats[PRECOMPUTED_HALF_PPR_KEY];
  return typeof precomputed === "number" && Number.isFinite(precomputed)
    ? round2(precomputed)
    : null;
}

export function isInactiveInjuryStatus(status: string | null | undefined): boolean {
  return !!status && INACTIVE_INJURY_STATUSES.has(status.trim().toLowerCase());
}

/** Eligible positions for a slot, or null if the slot is not optimized (K, DEF, IDP…). */
export function slotEligibility(slot: string): readonly string[] | null {
  return SLOT_ELIGIBILITY[slot] ?? null;
}

/** Starter slots from league.roster_positions (bench/IR/taxi removed, order kept). */
export function starterSlots(rosterPositions: readonly string[]): string[] {
  return rosterPositions.filter((slot) => !NON_STARTER_SLOTS.has(slot));
}

export function scoreCandidate(candidate: StartSitCandidate): ScoredStartSitPlayer {
  if (candidate.onBye) return { ...candidate, score: 0, zeroReason: "bye" };
  if (isInactiveInjuryStatus(candidate.injuryStatus)) {
    return { ...candidate, score: 0, zeroReason: "injury" };
  }
  const score =
    candidate.rawScore != null && Number.isFinite(candidate.rawScore) ? candidate.rawScore : 0;
  return { ...candidate, score, zeroReason: null };
}

/**
 * Build the optimal lineup and compare it with the actual Sleeper starters.
 *
 * @param rosterPositions league.roster_positions (incl. BN entries)
 * @param starterIds roster.starters — slot-aligned with the non-bench roster positions
 * @param candidates every rostered, non-IR, non-taxi player (incl. current starters)
 */
export function buildStartSitPlan(
  rosterPositions: readonly string[],
  starterIds: readonly (string | null)[],
  candidates: readonly StartSitCandidate[],
): StartSitPlan {
  const slots = starterSlots(rosterPositions);
  const scored = new Map(candidates.map((c) => [c.playerId, scoreCandidate(c)]));
  const currentStarterIds = new Set<string>();

  const current: LineupSlotAssignment[] = slots.map((slot, i) => {
    const id = starterIds[i];
    const player = id && id !== EMPTY_SLOT_ID ? (scored.get(id) ?? null) : null;
    if (player) currentStarterIds.add(player.playerId);
    return { slot, optimizable: slotEligibility(slot) !== null, player };
  });

  // Players locked into non-optimized slots (e.g. a K) never move.
  const locked = new Set(
    current.filter((a) => !a.optimizable && a.player).map((a) => a.player!.playerId),
  );
  const pool = [...scored.values()]
    .filter((p) => !locked.has(p.playerId))
    .sort((a, b) => comparePlayers(a, b, currentStarterIds));

  const optimalPlayers = assignSlots(slots, pool, currentStarterIds);
  const optimal: LineupSlotAssignment[] = slots.map((slot, i) => {
    const optimizable = slotEligibility(slot) !== null;
    return {
      slot,
      optimizable,
      player: optimizable ? optimalPlayers[i] : current[i].player,
    };
  });

  const currentTotal = round2(sumOptimizable(current));
  const optimalTotal = round2(sumOptimizable(optimal));

  return {
    current,
    optimal,
    currentTotal,
    optimalTotal,
    gain: round2(optimalTotal - currentTotal),
    swaps: buildSwaps(current, optimal),
    flaggedStarters: current
      .map((a) => a.player)
      .filter((p): p is ScoredStartSitPlayer => !!p && p.zeroReason !== null),
  };
}

// ── internals ────────────────────────────────────────────────

/** Score desc, then current starters first (avoid pointless swaps), then id for stability. */
function comparePlayers(
  a: ScoredStartSitPlayer,
  b: ScoredStartSitPlayer,
  currentStarterIds: ReadonlySet<string>,
): number {
  if (Math.abs(b.score - a.score) > EPSILON) return b.score - a.score;
  const aStarter = currentStarterIds.has(a.playerId) ? 1 : 0;
  const bStarter = currentStarterIds.has(b.playerId) ? 1 : 0;
  if (aStarter !== bStarter) return bStarter - aStarter;
  return a.playerId.localeCompare(b.playerId);
}

/**
 * Assign players to optimizable slots, most restrictive slot first.
 * Single-position slots are filled greedily (provably optimal); multi-position
 * (flex) slots are solved exactly with a small exhaustive search so that
 * overlapping flex types (e.g. WRRB_FLEX + REC_FLEX) cannot trap the greedy.
 * Objective: max total score, tie-break max retained current starters.
 */
function assignSlots(
  slots: readonly string[],
  sortedPool: readonly ScoredStartSitPlayer[],
  currentStarterIds: ReadonlySet<string>,
): (ScoredStartSitPlayer | null)[] {
  const result: (ScoredStartSitPlayer | null)[] = slots.map(() => null);
  const used = new Set<string>();

  const order = slots
    .map((slot, index) => ({ index, eligible: slotEligibility(slot) }))
    .filter((s): s is { index: number; eligible: readonly string[] } => s.eligible !== null)
    .sort((a, b) => a.eligible.length - b.eligible.length || a.index - b.index);

  const dedicated = order.filter((s) => s.eligible.length === 1);
  const flex = order.filter((s) => s.eligible.length > 1);

  for (const { index, eligible } of dedicated) {
    const pick = sortedPool.find((p) => !used.has(p.playerId) && eligible.includes(p.position));
    if (pick) {
      used.add(pick.playerId);
      result[index] = pick;
    }
  }

  if (flex.length === 0) return result;

  // Only the top-N remaining players per position can matter for N flex slots.
  const perPosition = new Map<string, number>();
  const flexPool = sortedPool.filter((p) => {
    if (used.has(p.playerId)) return false;
    if (!flex.some((s) => s.eligible.includes(p.position))) return false;
    const count = perPosition.get(p.position) ?? 0;
    if (count >= flex.length) return false;
    perPosition.set(p.position, count + 1);
    return true;
  });

  let best: { total: number; retained: number; picks: (ScoredStartSitPlayer | null)[] } | null =
    null;
  const picks: (ScoredStartSitPlayer | null)[] = flex.map(() => null);
  const taken = new Set<string>();

  const search = (depth: number, total: number, retained: number): void => {
    if (depth === flex.length) {
      if (
        !best ||
        total > best.total + EPSILON ||
        (Math.abs(total - best.total) <= EPSILON && retained > best.retained)
      ) {
        best = { total, retained, picks: [...picks] };
      }
      return;
    }
    const { eligible } = flex[depth];
    let any = false;
    for (const p of flexPool) {
      if (taken.has(p.playerId) || !eligible.includes(p.position)) continue;
      any = true;
      taken.add(p.playerId);
      picks[depth] = p;
      search(depth + 1, total + p.score, retained + (currentStarterIds.has(p.playerId) ? 1 : 0));
      taken.delete(p.playerId);
      picks[depth] = null;
    }
    if (!any) search(depth + 1, total, retained);
  };
  search(0, 0, 0);

  const solution = best as { picks: (ScoredStartSitPlayer | null)[] } | null;
  flex.forEach(({ index }, i) => {
    result[index] = solution?.picks[i] ?? null;
  });
  return result;
}

function sumOptimizable(lineup: readonly LineupSlotAssignment[]): number {
  return lineup.reduce((sum, a) => sum + (a.optimizable && a.player ? a.player.score : 0), 0);
}

/**
 * Pair players entering the optimal lineup with players leaving it.
 * Same-position pairs first (best in ↔ worst out), then cross-position, then empty slots.
 */
function buildSwaps(
  current: readonly LineupSlotAssignment[],
  optimal: readonly LineupSlotAssignment[],
): StartSitSwap[] {
  const currentIds = new Set(current.filter((a) => a.player).map((a) => a.player!.playerId));
  const optimalIds = new Set(optimal.filter((a) => a.player).map((a) => a.player!.playerId));

  const ins = optimal
    .filter((a) => a.optimizable && a.player && !currentIds.has(a.player.playerId))
    .map((a) => a.player!)
    .sort((a, b) => b.score - a.score);
  const outs = current
    .filter((a) => a.optimizable && a.player && !optimalIds.has(a.player.playerId))
    .map((a) => a.player!)
    .sort((a, b) => a.score - b.score);

  const swaps: StartSitSwap[] = [];
  const pair = (samePosition: boolean): void => {
    for (let i = 0; i < ins.length; ) {
      const start = ins[i];
      const outIndex = outs.findIndex((o) => !samePosition || o.position === start.position);
      if (outIndex === -1) {
        i++;
        continue;
      }
      const [sit] = outs.splice(outIndex, 1);
      ins.splice(i, 1);
      swaps.push({ start, sit, gain: round2(start.score - sit.score) });
    }
  };
  pair(true);
  pair(false);
  for (const start of ins) swaps.push({ start, sit: null, gain: round2(start.score) });

  return swaps.sort((a, b) => b.gain - a.gain);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
