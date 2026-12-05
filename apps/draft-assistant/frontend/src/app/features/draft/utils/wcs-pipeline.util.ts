/**
 * Pure building blocks of the Weighted Composite Score (WCS) pipeline.
 *
 * Extracted from DraftStore so other features (e.g. the Mock Draft Simulator)
 * can rank players exactly like the Draft page without duplicating the math.
 * DraftStore composes these inside its signal computeds; behaviour is identical.
 */
import type { DraftPlayerRow } from "../../../core/models";
import { PositionNeed, smartNeedTerm } from "./roster-strength.util";
import type { ConsensusInput } from "../../../core/services/consensus-aggregator.service";
import type { CfbdMetrics } from "../../../core/adapters/cfbd/cfbd.service";
import { normalizeCfbdName } from "../../../core/adapters/cfbd/cfbd.service";
import type { DraftMode } from "../config/mode-weights";
import { NEED_WEIGHTS, WCS_LIMITS } from "../config/mode-weights";
import type { ContextModInputs } from "./context-mod.util";
import type { RookieScoreInputs } from "./rookie-score.util";
import type { SchemeFitInputs } from "./scheme-fit.util";
import { computeTierCliff, TierCliffPlayer } from "../tier-cliff.util";

/** Minimal pick shape needed to attribute a drafted player to a roster. */
export interface RosterPickLike {
  roster_id?: number | null;
  player_id: string;
}

/** Tier-cliff info per player as consumed by WCS and the explanation engine. */
export interface TierCliffInfo {
  cliff: number;
  tier: number;
  thisMean: number;
  nextMean: number | null;
}

/** Compute how many picks until the user's turn in a snake draft (0 = user's pick now). */
export function calcPicksUntilMyTurn(
  currentPickNumber: number,
  userSlot: number,
  teams: number,
): number {
  const currentRound = Math.floor((currentPickNumber - 1) / teams);
  const pickInRound = ((currentPickNumber - 1) % teams) + 1;
  const userPickInRound = currentRound % 2 === 0 ? userSlot : teams - userSlot + 1;
  if (pickInRound <= userPickInRound) {
    return userPickInRound - pickInRound;
  }
  const nextRound = currentRound + 1;
  const nextRoundUserPick = nextRound % 2 === 0 ? userSlot : teams - userSlot + 1;
  return teams - pickInRound + nextRoundUserPick;
}

/** Count configured and filled roster slots from existing dynasty players + current draft picks. */
export function buildRosterFillInfo(
  rosterPositions: string[],
  picks: readonly RosterPickLike[],
  userRosterId: number | null,
  rows: readonly DraftPlayerRow[],
  existingRosterPlayerIds: readonly string[],
): { configuredByPos: Record<string, number>; filledByPos: Record<string, number> } {
  const configuredByPos: Record<string, number> = {};
  for (const slot of rosterPositions) {
    if (slot === "BN" || slot === "IR") continue;
    configuredByPos[slot] = (configuredByPos[slot] ?? 0) + 1;
  }
  const playerPositionById = new Map(rows.map((row) => [row.playerId, row.position] as const));
  const filledByPos: Record<string, number> = {};
  const countedIds = new Set<string>();
  // Seed with players already on the dynasty roster before this draft.
  for (const playerId of existingRosterPlayerIds) {
    const pos = playerPositionById.get(playerId) ?? null;
    if (pos) {
      filledByPos[pos] = (filledByPos[pos] ?? 0) + 1;
      countedIds.add(playerId);
    }
  }
  // Add players picked in this draft session, skipping keepers already seeded above.
  if (userRosterId !== null) {
    for (const pick of picks) {
      if (pick.roster_id !== userRosterId || countedIds.has(pick.player_id)) continue;
      const pos = playerPositionById.get(pick.player_id) ?? null;
      if (pos) filledByPos[pos] = (filledByPos[pos] ?? 0) + 1;
    }
  }
  return { configuredByPos, filledByPos };
}

/** Stage 1 input: one ConsensusInput per row that has at least one ranking source. */
export function buildConsensusInputs(rows: readonly DraftPlayerRow[]): ConsensusInput[] {
  const inputs: ConsensusInput[] = [];
  for (const row of rows) {
    const sources: ConsensusInput["sources"] = [];
    if (row.ktcRank !== null) sources.push({ source: "ktc", rank: row.ktcRank });
    if (row.averageRank !== null) sources.push({ source: "flock", rank: row.averageRank });
    if (row.flockRookieRank !== null)
      sources.push({ source: "flockRookie", rank: row.flockRookieRank });
    if (row.fantasyCalcValue !== null)
      sources.push({ source: "fantasycalc", value: row.fantasyCalcValue });
    if (row.fpAdpRank !== null) sources.push({ source: "fpAdp", rank: row.fpAdpRank });
    if (row.adpMean !== null) sources.push({ source: "ffcAdp", rank: row.adpMean });
    if (sources.length === 0) continue;
    inputs.push({ playerId: row.playerId, position: row.position, sources });
  }
  return inputs;
}

/** Stage 3: Jenks tiers + tier-cliff per player. */
export function buildTierCliffInfo(
  rows: readonly DraftPlayerRow[],
  baseMap: Map<string, { baseValue: number | null }>,
  pAvailMap: Map<string, number>,
): Map<string, TierCliffInfo> {
  const tcInputs: TierCliffPlayer[] = [];
  for (const row of rows) {
    const bv = baseMap.get(row.playerId)?.baseValue ?? null;
    if (bv === null) continue;
    tcInputs.push({
      playerId: row.playerId,
      position: row.position,
      baseValue: bv,
      pAvailAtNext: pAvailMap.get(row.playerId) ?? null,
    });
  }
  const { tierByPlayer, tierCliffByPlayer: cliffByPlayer } = computeTierCliff(tcInputs);
  const out = new Map<string, TierCliffInfo>();
  for (const [pid, t] of tierByPlayer) {
    out.set(pid, {
      cliff: cliffByPlayer.get(pid) ?? 0,
      tier: t.tier,
      thisMean: t.meanBaseValue,
      nextMean: t.nextTierMeanBaseValue,
    });
  }
  return out;
}

/**
 * Stage 4 NeedMultiplier:
 * clamp(1 + α·unfilledGap − β·stackedPenalty + γ·stackSynergy − δ·byeCluster, needMin, needMax)
 * (clamp range per mode from WCS_LIMITS).
 */
export function computeNeedMultipliers(
  rows: readonly DraftPlayerRow[],
  mode: DraftMode,
  configuredByPos: Record<string, number>,
  filledByPos: Record<string, number>,
  qbByTeam: Map<string, string>,
  byeWeekCounts: Map<number, number>,
  smartNeeds: ReadonlyMap<string, PositionNeed> | null = null,
): Map<string, number> {
  const { alpha, beta, gamma, delta } = NEED_WEIGHTS[mode];
  const { needMin, needMax } = WCS_LIMITS[mode];
  const out = new Map<string, number>();
  for (const row of rows) {
    const pos = row.position;
    const configured = configuredByPos[pos] ?? 0;
    if (!smartNeeds && configured === 0) {
      out.set(row.playerId, 1.0);
      continue;
    }
    // Need term — smart mode: league-relative position strength (REQ-SN2-05);
    // slot mode: UnfilledStarterGap minus StackedPenalty (above configured + 1 bench).
    let needTerm: number;
    if (smartNeeds) {
      needTerm = smartNeedTerm(smartNeeds.get(pos), alpha, beta);
    } else {
      const filled = filledByPos[pos] ?? 0;
      const unfilledGap = Math.max(0, configured - filled) / configured;
      const stackedPenalty = Math.max(0, filled - (configured + 1)) / configured;
      needTerm = alpha * unfilledGap - beta * stackedPenalty;
    }
    // "Pass-catcher" includes RB: QB-RB stacks are a real dynasty strategy.
    const stackSynergy =
      gamma > 0 && row.position !== "QB" && row.team && qbByTeam.has(row.team) ? 1 : 0;
    const byeCluster =
      delta > 0 && row.byeWeek != null && (byeWeekCounts.get(row.byeWeek) ?? 0) >= 3 ? 1 : 0;
    const raw = 1 + needTerm + gamma * stackSynergy - delta * byeCluster;
    out.set(row.playerId, Math.max(needMin, Math.min(needMax, raw)));
  }
  return out;
}

/** Per-player signals combined by the final WCS formula. */
export interface WcsSignals {
  baseValue: number;
  cliffRaw: number;
  pAvail: number | undefined;
  runHeat: number;
  vnp: number;
  needMult: number;
  contextMod: number;
}

/**
 * Stage 9: WCS = BaseValue × ContextMod × NeedMult × Bracket, where
 *   Bracket = clamp(1 + cliff + valueDelta + runHeat + vnp, bracketMin, bracketMax)
 *   cliff ∈ [0, cliffMax], vnp ∈ [−vnpMax, +vnpMax]   (limits per mode, WCS_LIMITS).
 * Scarcity/timing signals only break near-ties; they cannot override consensus value.
 */
export function combineWcs(s: WcsSignals, mode: DraftMode = "startup"): number {
  const lim = WCS_LIMITS[mode];
  const cliffNorm = s.baseValue > 0 ? Math.min(lim.cliffMax, s.cliffRaw / s.baseValue) : 0;
  const valueDeltaNorm = s.pAvail === undefined ? 0 : Math.max(0, 1 - s.pAvail) * 0.2;
  const vnp = Math.max(-lim.vnpMax, Math.min(lim.vnpMax, s.vnp));
  const bracket = Math.max(
    lim.bracketMin,
    Math.min(lim.bracketMax, 1 + Math.max(0, cliffNorm) + valueDeltaNorm + s.runHeat + vnp),
  );
  return s.baseValue * s.contextMod * s.needMult * bracket;
}

/** SchemeFit inputs (aDot/snapShare/depth chart not yet wired). */
export function buildSchemeFitInputs(rows: readonly DraftPlayerRow[]): SchemeFitInputs[] {
  return rows.map((row) => ({
    playerId: row.playerId,
    position: row.position,
    team: row.team,
    aDot: null,
    snapShare: null,
    depthChartOrder: null,
  }));
}

/** RookieScore inputs from rows + nflverse draft round + CFBD college metrics. */
export function buildRookieScoreInputs(
  rows: readonly DraftPlayerRow[],
  draftRoundByPlayer: Map<string, { round?: number | null }>,
  cfbdByName: Map<string, CfbdMetrics>,
): RookieScoreInputs[] {
  return rows.map((row) => ({
    playerId: row.playerId,
    position: row.position,
    nflRound: draftRoundByPlayer.get(row.playerId)?.round ?? null,
    yearsExp: row.yearsExp,
    cfbd: cfbdByName.get(normalizeCfbdName(row.fullName)) ?? null,
  }));
}

/** ContextMod inputs from rows + the per-player Eff/Scheme/Rookie maps. */
export function buildContextModInputs(
  rows: readonly DraftPlayerRow[],
  effMap: Map<string, number | null>,
  schemeMap: Map<string, number>,
  rookieMap: Map<string, number | null>,
  draftRoundByPlayer: Map<string, { round?: number | null }>,
): ContextModInputs[] {
  return rows.map((row) => ({
    playerId: row.playerId,
    position: row.position,
    age: row.age,
    nflRound: draftRoundByPlayer.get(row.playerId)?.round ?? null,
    yearsExp: row.yearsExp,
    effScore: effMap.get(row.playerId) ?? null,
    schemeFit: schemeMap.get(row.playerId) ?? null,
    rookieScore: rookieMap.get(row.playerId) ?? null,
  }));
}

/** Per-position starter-slot fill entry (REQ-PN-01 to REQ-PN-08). */
export interface StarterSlotNeed {
  position: string;
  configured: number;
  filled: number;
  remaining: number;
}

/**
 * Starter slots filled vs configured, with FLEX / SUPER_FLEX filled by the
 * surplus of eligible positions. K/DEF and other slots are listed as configured.
 */
export function computeStarterSlotNeeds(
  configuredByPos: Record<string, number>,
  filledByPos: Record<string, number>,
): StarterSlotNeed[] {
  const positionOrder = ["QB", "RB", "WR", "TE", "FLEX", "SUPER_FLEX", "K", "DEF"];
  const surplus = (pos: string): number =>
    Math.max(0, (filledByPos[pos] ?? 0) - (configuredByPos[pos] ?? 0));
  const flexEligibleSurplus = surplus("RB") + surplus("WR") + surplus("TE");
  const flexFilled = Math.min(configuredByPos["FLEX"] ?? 0, flexEligibleSurplus);
  const superFlexEligibleSurplus = surplus("QB") + Math.max(0, flexEligibleSurplus - flexFilled);
  const superFlexFilled = Math.min(configuredByPos["SUPER_FLEX"] ?? 0, superFlexEligibleSurplus);
  const effectiveFilledByPos: Record<string, number> = {
    ...filledByPos,
    FLEX: flexFilled,
    SUPER_FLEX: superFlexFilled,
  };
  return positionOrder
    .filter((pos) => (configuredByPos[pos] ?? 0) > 0)
    .map((pos) => {
      const configured = configuredByPos[pos] ?? 0;
      const filled = Math.min(effectiveFilledByPos[pos] ?? 0, configured);
      return { position: pos, configured, filled, remaining: configured - filled };
    });
}

/** True when every QB/RB/WR/TE/FLEX/SUPER_FLEX starter slot is filled. */
export function offensiveStartersFilled(needs: readonly StarterSlotNeed[]): boolean {
  const offensive = new Set(["QB", "RB", "WR", "TE", "FLEX", "SUPER_FLEX"]);
  return needs.filter((n) => offensive.has(n.position)).every((n) => n.remaining === 0);
}
