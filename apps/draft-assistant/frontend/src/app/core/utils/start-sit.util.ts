import { slotEligibility, solveLineup } from "./lineup-solver.util";

/** Shared with LineupSuggestionService, so that both treat the same players as unavailable. */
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

const NON_STARTER_SLOTS = new Set(["BN", "IR", "TAXI"]);

/** Placeholder Sleeper uses in `roster.starters` for an empty slot. */
const EMPTY_SLOT_ID = "0";

const EPSILON = 1e-9;

/** Teams publish inactives 90 minutes before kickoff: the last moment a surprise scratch shows up. */
const INACTIVES_LEAD_MS = 90 * 60 * 1000;

const DEFAULT_MIN_ORDER_BENEFIT = 2;

/** Not a known slot, so the lineup solver leaves it empty. */
const LOCKED_SLOT = "LOCKED";

export type ZeroReason = "bye" | "injury";

export interface StartSitCandidate {
  playerId: string;
  fullName: string;
  position: string;
  team: string | null;
  injuryStatus: string | null;
  onBye: boolean;
  rawScore: number | null;
  kickoff?: number | null;
}

export interface ScoredStartSitPlayer extends StartSitCandidate {
  score: number;
  zeroReason: ZeroReason | null;
}

export interface LineupSlotAssignment {
  slot: string;
  optimizable: boolean;
  player: ScoredStartSitPlayer | null;
}

export interface StartSitSwap {
  start: ScoredStartSitPlayer;
  sit: ScoredStartSitPlayer | null;
  gain: number;
}

export interface LineupOrderChange {
  later: ScoredStartSitPlayer;
  laterSlot: string;
  earlier: ScoredStartSitPlayer;
  earlierSlot: string;
  replacement: ScoredStartSitPlayer;
  benefit: number;
}

export interface StartSitOptions {
  now?: number;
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
  orderChanges: LineupOrderChange[];
  flaggedStarters: ScoredStartSitPlayer[];
}

export function isUnavailableInjuryStatus(status: string | null | undefined): boolean {
  return !!status && UNAVAILABLE_INJURY_STATUSES.has(status.trim().toUpperCase());
}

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

  const picks = solveLineup(slots, pool).filter(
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

/** Current starters win ties, which avoids pointless swaps; the id keeps the order stable. */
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

/** The total does not depend on the order, so moving a starter without need is only noise. */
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
 * If the later player is scratched at the last minute, the earlier game has already locked its
 * slot. A wider slot then lets more bench positions step in.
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
  const filled = solveLineup(openSlots, available).filter((p): p is ScoredStartSitPlayer => !!p);
  return { players: filled, total: filled.reduce((sum, p) => sum + p.score, 0) };
}

function isWiderSlot(wide: string, narrow: string): boolean {
  const w = slotEligibility(wide);
  const n = slotEligibility(narrow);
  return !!w && !!n && w.length > n.length && n.every((position) => w.includes(position));
}

function sumOptimizable(lineup: readonly LineupSlotAssignment[]): number {
  return lineup.reduce((sum, a) => sum + (a.optimizable && a.player ? a.player.score : 0), 0);
}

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
