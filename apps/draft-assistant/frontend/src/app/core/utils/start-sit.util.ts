/**
 * Start/Sit lineup optimizer — pure scoring + lineup assignment functions.
 *
 * REQ-SS-02: weekly score = Sleeper projected points in the league's reception scoring
 *            (computed by the caller, shared with LineupSuggestionService.buildSuggestions).
 * REQ-SS-03: unavailable (Out/IR/PUP/Sus/NA/Doubtful/COV) or bye players score 0.
 * REQ-SS-04: fill starter slots most-restrictive first; K/DEF/IDP are kept as-is.
 * REQ-SS-05: compare with the user's actual starters → swaps + totals.
 * REQ-SS-08: starters keep their slot; a new order is only proposed when a later kickoff in a
 *            wider slot opens up a better late replacement.
 */

/**
 * Sleeper injury designations that mean the player should not be started.
 * Single source of truth for the optimizer and LineupSuggestionService.
 */
const UNAVAILABLE_INJURY_STATUSES = new Set([
  "OUT",
  "O",
  "IR",
  "PUP",
  "SUS",
  "NA",
  "DOUBTFUL",
  "D",
  "COV",
]);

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

/** Teams publish inactives 90 minutes before kickoff: the last moment a surprise scratch shows up. */
const INACTIVES_LEAD_MS = 90 * 60 * 1000;

/** Default edge (points) a late replacement needs before a new slot order is proposed. */
const DEFAULT_MIN_ORDER_BENEFIT = 2;

/** Never matches a slot in SLOT_ELIGIBILITY, so `assignSlots` leaves it alone. */
const LOCKED_SLOT = "LOCKED";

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
  /** Kickoff of the player's game (epoch ms); null / missing = unknown. */
  kickoff?: number | null;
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

/** Two starters trading slots because the later kickoff belongs in the wider slot. */
export interface LineupOrderChange {
  /** Later kickoff → moves to the wider slot. */
  later: ScoredStartSitPlayer;
  laterSlot: string;
  /** Earlier kickoff → moves to the narrower slot. */
  earlier: ScoredStartSitPlayer;
  earlierSlot: string;
  /** Bench player who can only step in for `later` with the new order. */
  replacement: ScoredStartSitPlayer;
  /** Points the new order saves if `later` is a late scratch. */
  benefit: number;
}

export interface StartSitOptions {
  /** Current time (epoch ms); players whose game has started are not re-ordered. */
  now?: number;
  /** False when scores are not projected points (no order proposals then). */
  proposeOrder?: boolean;
  minOrderBenefit?: number;
}

export interface StartSitPlan {
  current: LineupSlotAssignment[];
  optimal: LineupSlotAssignment[];
  currentTotal: number;
  optimalTotal: number;
  gain: number;
  swaps: StartSitSwap[];
  /** Why starters change slots in `optimal`; slot order otherwise follows the current lineup. */
  orderChanges: LineupOrderChange[];
  /** Players in the current lineup who are on bye or inactive. */
  flaggedStarters: ScoredStartSitPlayer[];
}

export function isUnavailableInjuryStatus(status: string | null | undefined): boolean {
  return !!status && UNAVAILABLE_INJURY_STATUSES.has(status.trim().toUpperCase());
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
  if (isUnavailableInjuryStatus(candidate.injuryStatus)) {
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
 * @param options clock and rules for proposing a new slot order
 */
export function buildStartSitPlan(
  rosterPositions: readonly string[],
  starterIds: readonly (string | null)[],
  candidates: readonly StartSitCandidate[],
  options: StartSitOptions = {},
): StartSitPlan {
  const { now = Date.now(), proposeOrder = true } = options;
  const minOrderBenefit = options.minOrderBenefit ?? DEFAULT_MIN_ORDER_BENEFIT;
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

  const picks = assignSlots(slots, pool, currentStarterIds).filter(
    // Filling an empty slot with someone who scores nothing is not a suggestion.
    (p): p is ScoredStartSitPlayer => !!p && (p.score > 0 || currentStarterIds.has(p.playerId)),
  );
  const settled = keepCurrentSlots(current, picks, now);
  const { players: optimalPlayers, changes } = proposeOrder
    ? proposeKickoffOrder(slots, settled, pool, now, minOrderBenefit)
    : { players: settled, changes: [] };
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
    orderChanges: changes.filter((c) => {
      const before = current.findIndex((a) => a.player?.playerId === c.later.playerId);
      const after = optimal.findIndex((a) => a.player?.playerId === c.later.playerId);
      return before !== after;
    }),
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

/**
 * Spread the chosen players over the slots so that as many as possible stay where they are.
 * The total does not depend on the order, so moving a starter without need is only noise.
 * Exact search over (slot, set of placed players).
 */
function keepCurrentSlots(
  current: readonly LineupSlotAssignment[],
  picks: readonly ScoredStartSitPlayer[],
  now: number,
): (ScoredStartSitPlayer | null)[] {
  interface Step {
    stays: number;
    pick: number;
    previous: Step | null;
  }
  // A game that has started locks the slot: keeping that player outweighs everything else.
  const stayWeight = (p: ScoredStartSitPlayer): number =>
    p.kickoff != null && p.kickoff <= now ? current.length + 1 : 1;

  let states = new Map<number, Step>([[0, { stays: 0, pick: -1, previous: null }]]);
  for (const { slot, optimizable, player } of current) {
    const eligible = optimizable ? (slotEligibility(slot) ?? []) : [];
    const next = new Map<number, Step>();
    const offer = (placed: number, step: Step): void => {
      const known = next.get(placed);
      if (!known || step.stays > known.stays) next.set(placed, step);
    };
    for (const [placed, previous] of states) {
      offer(placed, { stays: previous.stays, pick: -1, previous });
      if (!optimizable) continue;
      picks.forEach((p, i) => {
        if (placed & (1 << i)) return;
        const stays = p.playerId === player?.playerId;
        if (!stays && !eligible.includes(p.position)) return;
        offer(placed | (1 << i), {
          stays: previous.stays + (stays ? stayWeight(p) : 0),
          pick: i,
          previous,
        });
      });
    }
    states = next;
  }

  const result: (ScoredStartSitPlayer | null)[] = [];
  let step = states.get((1 << picks.length) - 1) ?? null;
  while (step?.previous) {
    result.unshift(step.pick >= 0 ? picks[step.pick] : null);
    step = step.previous;
  }
  return result;
}

/**
 * REQ-SS-08: put a later kickoff in a wider slot when that pays off. If the later player is
 * scratched at the last minute, the earlier game has already locked its slot; the wider slot
 * then lets more bench positions step in. Proposed only when the best replacement line-up is
 * at least `minBenefit` points better than with the unchanged order.
 */
function proposeKickoffOrder(
  slots: readonly string[],
  lineup: readonly (ScoredStartSitPlayer | null)[],
  pool: readonly ScoredStartSitPlayer[],
  now: number,
  minBenefit: number,
): { players: (ScoredStartSitPlayer | null)[]; changes: LineupOrderChange[] } {
  let players = [...lineup];
  const changes: LineupOrderChange[] = [];
  const moved = new Set<string>();

  for (;;) {
    let best: { players: (ScoredStartSitPlayer | null)[]; change: LineupOrderChange } | null = null;

    for (let narrow = 0; narrow < slots.length; narrow++) {
      const later = players[narrow];
      if (!later || moved.has(later.playerId) || later.score <= 0 || later.kickoff == null) {
        continue;
      }
      const decisionTime = later.kickoff - INACTIVES_LEAD_MS;

      for (let wide = 0; wide < slots.length; wide++) {
        const earlier = players[wide];
        if (!earlier || moved.has(earlier.playerId) || earlier.kickoff == null) continue;
        if (earlier.kickoff <= now || earlier.kickoff > decisionTime) continue;
        if (!isWiderSlot(slots[wide], slots[narrow])) continue;
        if (!slotEligibility(slots[narrow])?.includes(earlier.position)) continue;

        const swapped = [...players];
        swapped[wide] = later;
        swapped[narrow] = earlier;
        const before = bestWithout(later, decisionTime, slots, players, pool);
        const after = bestWithout(later, decisionTime, slots, swapped, pool);
        const benefit = round2(after.total - before.total);
        if (benefit < minBenefit || benefit <= (best?.change.benefit ?? 0)) continue;

        const starting = new Set(players.map((p) => p?.playerId));
        const replacement = after.players
          .filter((p) => !starting.has(p.playerId) && !before.players.includes(p))
          .sort((a, b) => b.score - a.score)[0];
        if (!replacement) continue;
        best = {
          players: swapped,
          change: {
            later,
            laterSlot: slots[wide],
            earlier,
            earlierSlot: slots[narrow],
            replacement,
            benefit,
          },
        };
      }
    }

    if (!best) return { players, changes };
    players = best.players;
    changes.push(best.change);
    moved.add(best.change.later.playerId).add(best.change.earlier.playerId);
  }
}

/** Best line-up for the slots still open at `time` once `scratched` is ruled out. */
function bestWithout(
  scratched: ScoredStartSitPlayer,
  time: number,
  slots: readonly string[],
  players: readonly (ScoredStartSitPlayer | null)[],
  pool: readonly ScoredStartSitPlayer[],
): { players: ScoredStartSitPlayer[]; total: number } {
  const isOpen = (p: ScoredStartSitPlayer): boolean => p.kickoff != null && p.kickoff > time;
  const openSlots = slots.map((slot, i) => {
    const player = players[i];
    return !player || isOpen(player) ? slot : LOCKED_SLOT;
  });
  const available = pool.filter(
    (p) => p.playerId !== scratched.playerId && p.score > 0 && isOpen(p),
  );
  const filled = assignSlots(openSlots, available, new Set()).filter(
    (p): p is ScoredStartSitPlayer => !!p,
  );
  return { players: filled, total: filled.reduce((sum, p) => sum + p.score, 0) };
}

/** True when `wide` accepts every position of `narrow` and at least one more. */
function isWiderSlot(wide: string, narrow: string): boolean {
  const w = slotEligibility(wide);
  const n = slotEligibility(narrow);
  return !!w && !!n && w.length > n.length && n.every((position) => w.includes(position));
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
