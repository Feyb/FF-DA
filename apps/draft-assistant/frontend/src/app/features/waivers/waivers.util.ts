/**
 * Pure scoring / drop / FAAB-bid logic for the Waiver Wire feature (REQ-WW-*).
 * No Angular dependencies so every function is unit-testable in isolation.
 */

export type WaiverPosition = "QB" | "RB" | "WR" | "TE";
export const WAIVER_POSITIONS: readonly WaiverPosition[] = ["QB", "RB", "WR", "TE"];

/** Which consensus value set a league is scored with (REQ-WW-03). */
export type WaiverValueMode = "dynasty" | "redraft";

/**
 * Score weights (REQ-WW-04). Score = value + trendingBoost + needBoost.
 * - `value`: consensus BaseValue (0-100) multiplier.
 * - `trendingMax`: boost for the most-added player in the last 24 h; others scale by
 *   log(1 + adds) / log(1 + maxAdds) so a handful of adds still counts a little.
 * - `needMax`: boost when the weakest starter able to fill the position is worth 0;
 *   scales linearly to 0 at `needThreshold` (≈ a mid-pack starter on the 0-100 scale).
 */
export const WAIVER_WEIGHTS = {
  value: 1,
  trendingMax: 15,
  needMax: 10,
  needThreshold: 50,
} as const;

/** Consensus source weights per value mode (REQ-WW-03). */
export const WAIVER_SOURCE_WEIGHTS: Record<WaiverValueMode, Record<string, number>> = {
  dynasty: { ktc: 1, flock: 1, fc: 1 },
  redraft: { fc: 1, ffc: 1 },
};

/**
 * FAAB bid table (REQ-WW-07): first tier whose `minScore` the add's score reaches
 * wins; bid = floor(remaining × pct), at least $1 while any budget remains.
 */
export interface FaabBidTier {
  tier: number;
  label: string;
  minScore: number;
  pct: number;
}

export const FAAB_BID_TIERS: readonly FaabBidTier[] = [
  { tier: 1, label: "Priority add", minScore: 80, pct: 0.3 },
  { tier: 2, label: "Strong add", minScore: 60, pct: 0.15 },
  { tier: 3, label: "Depth add", minScore: 40, pct: 0.05 },
  { tier: 4, label: "Speculative", minScore: Number.NEGATIVE_INFINITY, pct: 0.01 },
];

/** Starter slots we can fill from QB/RB/WR/TE; all other roster_positions are ignored. */
export const SLOT_ELIGIBILITY: Readonly<Record<string, readonly WaiverPosition[]>> = {
  QB: ["QB"],
  RB: ["RB"],
  WR: ["WR"],
  TE: ["TE"],
  FLEX: ["RB", "WR", "TE"],
  WRRB_FLEX: ["RB", "WR"],
  REC_FLEX: ["WR", "TE"],
  SUPER_FLEX: ["QB", "RB", "WR", "TE"],
};

/** roster_positions entries that are not active-roster spots. */
const NON_ACTIVE_SLOTS = new Set(["IR", "TAXI"]);

export interface ValuedPlayer {
  playerId: string;
  position: string;
  /** Consensus BaseValue (0-100); 0 when no source ranks the player. */
  value: number;
}

export interface LineupSlot {
  slot: string;
  player: ValuedPlayer | null;
}

export function isWaiverPosition(position: string): position is WaiverPosition {
  return (WAIVER_POSITIONS as readonly string[]).includes(position);
}

/** Sleeper `league.settings.type`: 0 redraft, 1 keeper, 2 dynasty. Keeper uses dynasty values. */
export function valueModeForLeague(
  settings: Record<string, unknown> | null | undefined,
): WaiverValueMode {
  const type = Number(settings?.["type"] ?? 0);
  return type === 1 || type === 2 ? "dynasty" : "redraft";
}

/**
 * Greedy optimal lineup: fill the most restrictive slots first, each with the
 * highest-value eligible player not yet used. Only QB/RB/WR/TE/flex slots are filled.
 */
export function fillLineup(
  rosterPositions: readonly string[],
  players: readonly ValuedPlayer[],
): LineupSlot[] {
  const slots = rosterPositions
    .map((slot, index) => ({ slot, index, eligible: SLOT_ELIGIBILITY[slot] }))
    .filter((s): s is { slot: string; index: number; eligible: readonly WaiverPosition[] } =>
      Array.isArray(s.eligible),
    )
    .sort((a, b) => a.eligible.length - b.eligible.length || a.index - b.index);

  const pool = [...players].sort((a, b) => b.value - a.value);
  const used = new Set<string>();
  const assigned = new Map<number, ValuedPlayer | null>();

  for (const s of slots) {
    const pick = pool.find(
      (p) => !used.has(p.playerId) && (s.eligible as readonly string[]).includes(p.position),
    );
    if (pick) used.add(pick.playerId);
    assigned.set(s.index, pick ?? null);
  }

  return [...assigned.entries()]
    .sort(([a], [b]) => a - b)
    .map(([index, player]) => ({ slot: rosterPositions[index], player }));
}

/**
 * Value of the weakest starter that a player of each position could replace
 * (empty slot = 0). `null` = the league has no slot for that position.
 */
export function weakestStarterByPosition(
  lineup: readonly LineupSlot[],
): Record<WaiverPosition, number | null> {
  const result: Record<WaiverPosition, number | null> = { QB: null, RB: null, WR: null, TE: null };
  for (const { slot, player } of lineup) {
    const value = player?.value ?? 0;
    for (const pos of SLOT_ELIGIBILITY[slot] ?? []) {
      const current = result[pos];
      result[pos] = current === null ? value : Math.min(current, value);
    }
  }
  return result;
}

export function needBoost(weakestStarterValue: number | null): number {
  if (weakestStarterValue === null) return 0;
  const { needMax, needThreshold } = WAIVER_WEIGHTS;
  const ratio = (needThreshold - weakestStarterValue) / needThreshold;
  return needMax * Math.min(1, Math.max(0, ratio));
}

export function trendingBoost(adds: number, maxAdds: number): number {
  if (adds <= 0 || maxAdds <= 0) return 0;
  return WAIVER_WEIGHTS.trendingMax * Math.min(1, Math.log1p(adds) / Math.log1p(maxAdds));
}

export interface ScoreBreakdown {
  score: number;
  valuePart: number;
  trendingPart: number;
  needPart: number;
}

export function scoreFreeAgent(
  value: number,
  trendingPart: number,
  needPart: number,
): ScoreBreakdown {
  const valuePart = WAIVER_WEIGHTS.value * value;
  return { score: valuePart + trendingPart + needPart, valuePart, trendingPart, needPart };
}

export type DropSuggestion =
  | { kind: "open-spot" }
  | { kind: "drop"; player: ValuedPlayer }
  | { kind: "none" };

/**
 * Lowest-value bench player whose removal leaves every filled starter slot
 * filled (REQ-WW-05). `activePlayers` excludes IR and taxi. Non-skill players
 * (K, DEF, IDP) count toward roster capacity but are never suggested.
 */
export function suggestDrop(
  rosterPositions: readonly string[],
  activePlayers: readonly ValuedPlayer[],
): DropSuggestion {
  const capacity = rosterPositions.filter((p) => !NON_ACTIVE_SLOTS.has(p)).length;
  if (activePlayers.length < capacity) return { kind: "open-spot" };

  const skill = activePlayers.filter((p) => isWaiverPosition(p.position));
  const lineup = fillLineup(rosterPositions, skill);
  const filledCount = lineup.filter((s) => s.player).length;
  const starterIds = new Set(lineup.flatMap((s) => (s.player ? [s.player.playerId] : [])));

  const bench = skill.filter((p) => !starterIds.has(p.playerId)).sort((a, b) => a.value - b.value);

  for (const candidate of bench) {
    const remaining = skill.filter((p) => p.playerId !== candidate.playerId);
    const refilled = fillLineup(rosterPositions, remaining).filter((s) => s.player).length;
    if (refilled >= filledCount) return { kind: "drop", player: candidate };
  }
  return { kind: "none" };
}

/** Net value gain of add vs. drop (open spot = full add value). */
export function netValueGain(addValue: number, drop: DropSuggestion): number | null {
  if (drop.kind === "open-spot") return addValue;
  if (drop.kind === "drop") return addValue - drop.player.value;
  return null;
}

export type WaiverBudget =
  | { mode: "faab"; budget: number; used: number; remaining: number }
  | { mode: "priority"; priority: number | null };

/** REQ-WW-07: FAAB when `league.settings.waiver_type === 2`, else rolling priority. */
export function resolveWaiverBudget(
  leagueSettings: Record<string, unknown> | null | undefined,
  rosterSettings: Record<string, unknown> | null | undefined,
): WaiverBudget {
  if (Number(leagueSettings?.["waiver_type"]) === 2) {
    const budget = Math.max(0, Number(leagueSettings?.["waiver_budget"] ?? 0) || 0);
    const used = Math.max(0, Number(rosterSettings?.["waiver_budget_used"] ?? 0) || 0);
    return { mode: "faab", budget, used, remaining: Math.max(0, budget - used) };
  }
  const raw = rosterSettings?.["waiver_position"];
  const priority = raw === undefined || raw === null || raw === "" ? null : Number(raw);
  return { mode: "priority", priority: Number.isFinite(priority) ? priority : null };
}

export interface FaabBid {
  tier: FaabBidTier;
  amount: number;
}

export function suggestFaabBid(score: number, remaining: number): FaabBid {
  const tier = FAAB_BID_TIERS.find((t) => score >= t.minScore) ?? FAAB_BID_TIERS.at(-1)!;
  if (remaining <= 0) return { tier, amount: 0 };
  const amount = Math.min(remaining, Math.max(1, Math.floor(remaining * tier.pct)));
  return { tier, amount };
}

/** Any Sleeper injury designation (Questionable, Doubtful, Out, IR, PUP, Sus, …). */
export function isInjured(injuryStatus: string | null | undefined): boolean {
  const s = injuryStatus?.trim().toLowerCase();
  return !!s && s !== "healthy" && s !== "active";
}

export interface RosterLike {
  players: string[] | null;
  reserve: string[] | null;
  taxi?: string[] | null;
}

export function rosteredPlayerIds(rosters: readonly RosterLike[]): Set<string> {
  const ids = new Set<string>();
  for (const r of rosters) {
    for (const id of [...(r.players ?? []), ...(r.reserve ?? []), ...(r.taxi ?? [])]) ids.add(id);
  }
  return ids;
}

export interface FreeAgentFilters {
  positions: readonly WaiverPosition[];
  rookiesOnly: boolean;
  hideInjured: boolean;
}

export interface FilterablePlayer {
  position: string;
  rookie: boolean;
  injuryStatus: string | null;
}

export function filterFreeAgents<T extends FilterablePlayer>(
  players: readonly T[],
  filters: FreeAgentFilters,
): T[] {
  const positions = new Set<string>(filters.positions);
  return players.filter(
    (p) =>
      positions.has(p.position) &&
      (!filters.rookiesOnly || p.rookie) &&
      (!filters.hideInjured || !isInjured(p.injuryStatus)),
  );
}

/** Minimal row shape needed to build consensus inputs. */
export interface ConsensusSourceRow {
  playerId: string;
  position: string;
  ktcRank: number | null;
  averageRank: number | null;
  fantasyCalcValue: number | null;
  adpMean: number | null;
}

export interface ConsensusInputLike {
  playerId: string;
  position: string;
  sources: { source: string; rank?: number; value?: number }[];
}

/**
 * Dynasty: KTC rank + Flock average rank + FantasyCalc dynasty value.
 * Redraft: FantasyCalc redraft value + FFC ADP (as a rank).
 */
export function buildConsensusInputs(
  rows: readonly ConsensusSourceRow[],
  mode: WaiverValueMode,
  fcDynastyValueById: ReadonlyMap<string, number> = new Map(),
): ConsensusInputLike[] {
  return rows.map((row) => {
    const sources: ConsensusInputLike["sources"] = [];
    if (mode === "dynasty") {
      if (row.ktcRank != null) sources.push({ source: "ktc", rank: row.ktcRank });
      if (row.averageRank != null) sources.push({ source: "flock", rank: row.averageRank });
      const fc = fcDynastyValueById.get(row.playerId);
      if (fc != null) sources.push({ source: "fc", value: fc });
    } else {
      if (row.fantasyCalcValue != null) sources.push({ source: "fc", value: row.fantasyCalcValue });
      if (row.adpMean != null) sources.push({ source: "ffc", rank: row.adpMean });
    }
    return { playerId: row.playerId, position: row.position, sources };
  });
}

export interface FreeAgentInput {
  playerId: string;
  fullName: string;
  position: WaiverPosition;
  team: string | null;
  age: number | null;
  rookie: boolean;
  injuryStatus: string | null;
  byeWeek: number | null;
  value: number;
}

export interface WaiverSuggestion extends FreeAgentInput, ScoreBreakdown {
  trendingAdds: number;
  netGain: number | null;
  bid: FaabBid | null;
}

export interface BuildSuggestionsInput {
  freeAgents: readonly FreeAgentInput[];
  trendingAdds: ReadonlyMap<string, number>;
  /** Weakest-starter value per position for the user's lineup; null map = no user roster. */
  weakest: Record<WaiverPosition, number | null> | null;
  drop: DropSuggestion | null;
  budget: WaiverBudget | null;
}

/** Score, rank (desc) and annotate every free agent with drop net gain and FAAB bid. */
export function buildWaiverSuggestions(input: BuildSuggestionsInput): WaiverSuggestion[] {
  const maxAdds = Math.max(0, ...input.trendingAdds.values());
  return input.freeAgents
    .map((fa): WaiverSuggestion => {
      const adds = input.trendingAdds.get(fa.playerId) ?? 0;
      const breakdown = scoreFreeAgent(
        fa.value,
        trendingBoost(adds, maxAdds),
        input.weakest ? needBoost(input.weakest[fa.position]) : 0,
      );
      const bid =
        input.budget?.mode === "faab"
          ? suggestFaabBid(breakdown.score, input.budget.remaining)
          : null;
      return {
        ...fa,
        ...breakdown,
        trendingAdds: adds,
        netGain: input.drop ? netValueGain(fa.value, input.drop) : null,
        bid,
      };
    })
    .sort((a, b) => b.score - a.score || b.value - a.value || a.fullName.localeCompare(b.fullName));
}
