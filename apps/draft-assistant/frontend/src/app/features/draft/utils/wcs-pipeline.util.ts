/**
 * Pure building blocks of the Weighted Composite Score (WCS) pipeline.
 *
 * Extracted from DraftStore so other features (e.g. the Mock Draft Simulator)
 * can rank players exactly like the Draft page without duplicating the math.
 * DraftStore composes these inside its signal computeds; behaviour is identical.
 */
import type { DraftPlayerRow } from "../../../core/models";
import {
  computeLeagueStrengths,
  mergeRostersWithPicks,
  PositionNeed,
  rankRosterPositions,
  smartNeedTerm,
  StrengthPlayer,
  TeamRoster,
  withoutPlayers,
} from "./roster-strength.util";
import type { ConsensusInput } from "../../../core/services/consensus-aggregator.service";
import type { CfbdMetrics } from "../../../core/adapters/cfbd/cfbd.service";
import { normalizeCfbdName } from "../../../core/adapters/cfbd/cfbd.service";
import type { DraftMode } from "../config/mode-weights";
import { NEED_LIMITS, NEED_WEIGHTS } from "../config/mode-weights";
import type { RookieScoreInputs } from "./rookie-score.util";
import type { SchemeFitInputs } from "./scheme-fit.util";
import { slotEligibility } from "../../../core/utils/lineup-solver.util";

/** Minimal pick shape needed to attribute a drafted player to a roster. */
export interface RosterPickLike {
  roster_id?: number | null;
  player_id: string;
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

/**
 * ADP → value: the FantasyCalc value of the player drafted at that place. Puts both
 * redraft sources on one scale, so a player missing from one of them is not over- or
 * underrated. Null without FantasyCalc values.
 */
function adpToValueCurve(rows: readonly DraftPlayerRow[]): ((adp: number) => number) | null {
  const values = rows
    .map((r) => r.fantasyCalcValue)
    .filter((v): v is number => v !== null)
    .sort((a, b) => b - a);
  if (values.length === 0) return null;
  const at = (i: number): number => values[Math.min(Math.max(i, 0), values.length - 1)];
  return (adp) => {
    const lower = Math.floor(adp);
    return at(lower - 1) + (adp - lower) * (at(lower) - at(lower - 1));
  };
}

/** Stage 1 input: one ConsensusInput per row that has at least one ranking source. */
export function buildConsensusInputs(
  rows: readonly DraftPlayerRow[],
  mode: DraftMode,
): ConsensusInput[] {
  const adpValue = mode === "redraft" ? adpToValueCurve(rows) : null;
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
    if (row.adpMean !== null) {
      sources.push(
        adpValue
          ? { source: "ffcAdp", value: adpValue(row.adpMean) }
          : { source: "ffcAdp", rank: row.adpMean },
      );
    }
    if (sources.length === 0) continue;
    inputs.push({ playerId: row.playerId, position: row.position, sources });
  }
  return inputs;
}

/** Starter spots of the league and who fills them. */
interface StarterFill {
  /** Flex slot → spots still open. */
  openFlex: Map<string, number>;
  /** Flex slot → position → spots taken by that position's extra players. */
  flexUse: Map<string, Record<string, number>>;
}

/** Narrow flex spots are filled first; a superflex spot goes to an extra QB before others. */
function fillFlexSpots(
  configuredByPos: Record<string, number>,
  filledByPos: Record<string, number>,
): StarterFill {
  const surplus: Record<string, number> = {};
  for (const pos of ["QB", "RB", "WR", "TE"]) {
    surplus[pos] = Math.max(0, (filledByPos[pos] ?? 0) - (configuredByPos[pos] ?? 0));
  }
  const flexSlots = Object.keys(configuredByPos)
    .filter((slot) => (slotEligibility(slot)?.length ?? 0) > 1)
    .sort((a, b) => slotEligibility(a)!.length - slotEligibility(b)!.length);
  const openFlex = new Map<string, number>();
  const flexUse = new Map<string, Record<string, number>>();
  for (const slot of flexSlots) {
    const use: Record<string, number> = {};
    let open = configuredByPos[slot];
    while (open > 0) {
      const pos = [...slotEligibility(slot)!]
        .filter((p) => surplus[p] > 0)
        .sort((a, b) => (b === "QB" ? 1 : 0) - (a === "QB" ? 1 : 0) || surplus[b] - surplus[a])[0];
      if (!pos) break;
      surplus[pos]--;
      use[pos] = (use[pos] ?? 0) + 1;
      open--;
    }
    openFlex.set(slot, open);
    flexUse.set(slot, use);
  }
  return { openFlex, flexUse };
}

export interface PositionStarterNeed {
  /** Open starting spots this position can fill, flex spots included. */
  open: number;
  /** Starting spots this position can fill at all. */
  capacity: number;
  /** Players beyond the spots they can start in plus one backup. */
  extra: number;
}

/** Starter need per position with FLEX and SUPERFLEX counted (REQ-NEED-01 to REQ-NEED-03). */
export function positionStarterNeeds(
  configuredByPos: Record<string, number>,
  filledByPos: Record<string, number>,
): Record<"QB" | "RB" | "WR" | "TE", PositionStarterNeed> {
  const { openFlex, flexUse } = fillFlexSpots(configuredByPos, filledByPos);
  const needFor = (pos: string): PositionStarterNeed => {
    const configured = configuredByPos[pos] ?? 0;
    const filled = filledByPos[pos] ?? 0;
    let open = Math.max(0, configured - filled);
    let capacity = configured;
    let usable = configured;
    for (const [slot, openSpots] of openFlex) {
      if (!slotEligibility(slot)!.includes(pos)) continue;
      open += openSpots;
      capacity += configuredByPos[slot];
      usable += openSpots + (flexUse.get(slot)?.[pos] ?? 0);
    }
    return { open, capacity, extra: Math.max(0, filled - (usable + 1)) };
  };
  return { QB: needFor("QB"), RB: needFor("RB"), WR: needFor("WR"), TE: needFor("TE") };
}

/**
 * NeedMultiplier:
 * clamp(1 + α·openShare − β·extraShare + γ·stackSynergy − δ·byeCluster, needMin, needMax)
 * (clamp range per mode from NEED_LIMITS).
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
  const { needMin, needMax } = NEED_LIMITS[mode];
  const starterNeeds = positionStarterNeeds(configuredByPos, filledByPos);
  const out = new Map<string, number>();
  for (const row of rows) {
    const pos = row.position;
    const need = starterNeeds[pos];
    if (!smartNeeds && !need?.capacity) {
      out.set(row.playerId, 1.0);
      continue;
    }
    // Need term — smart mode: league-relative position strength (REQ-SN2-05);
    // slot mode: share of open starting spots minus players who could not start.
    let needTerm: number;
    if (smartNeeds) {
      needTerm = smartNeedTerm(smartNeeds.get(pos), alpha, beta);
    } else {
      const extraShare = need.extra / Math.max(1, configuredByPos[pos] ?? 0);
      needTerm = alpha * (need.open / need.capacity) - beta * extraShare;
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

/** NFL draft round for the explanation: only says something in a player's first three seasons. */
export function recentNflRound(
  row: Pick<DraftPlayerRow, "playerId" | "yearsExp">,
  draftPicks: ReadonlyMap<string, { round: number | null }>,
): number | null {
  if (row.yearsExp === null || row.yearsExp > 2) return null;
  return draftPicks.get(row.playerId)?.round ?? null;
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
  const positionOrder = [
    "QB",
    "RB",
    "WR",
    "TE",
    "WRRB_FLEX",
    "REC_FLEX",
    "FLEX",
    "SUPER_FLEX",
    "K",
    "DEF",
  ];
  const { openFlex } = fillFlexSpots(configuredByPos, filledByPos);
  const effectiveFilledByPos: Record<string, number> = { ...filledByPos };
  for (const [slot, open] of openFlex) effectiveFilledByPos[slot] = configuredByPos[slot] - open;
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
  return needs.filter((n) => slotEligibility(n.position) !== null).every((n) => n.remaining === 0);
}

export interface SmartNeeds {
  active: boolean;
  needs: PositionNeed[];
  beforeDraft: PositionNeed[];
}

/**
 * Smart roster needs (REQ-SN2-01 to REQ-SN2-09): league-relative position strength of
 * every roster (existing players + picks in this draft). Active in rookie drafts, and in
 * startup/redraft once the user's offensive starter slots are filled.
 */
export function computeSmartNeeds(input: {
  mode: DraftMode;
  rosterPositions: string[];
  leagueRosters: readonly TeamRoster[];
  picks: readonly RosterPickLike[];
  userRosterId: number | null;
  existingRosterPlayerIds: readonly string[];
  rows: readonly DraftPlayerRow[];
  base: ReadonlyMap<string, { baseValue: number | null }>;
}): SmartNeeds {
  const { mode, rosterPositions, leagueRosters, picks, userRosterId, rows } = input;
  const inactive: SmartNeeds = { active: false, needs: [], beforeDraft: [] };
  if (userRosterId === null || leagueRosters.length < 2) return inactive;
  if (mode !== "rookie") {
    const { configuredByPos, filledByPos } = buildRosterFillInfo(
      rosterPositions,
      picks,
      userRosterId,
      rows,
      input.existingRosterPlayerIds,
    );
    if (!offensiveStartersFilled(computeStarterSlotNeeds(configuredByPos, filledByPos))) {
      return inactive;
    }
  }
  const players = new Map<string, StrengthPlayer>();
  for (const row of rows) {
    players.set(row.playerId, {
      playerId: row.playerId,
      position: row.position,
      value: input.base.get(row.playerId)?.baseValue ?? null,
      age: row.age,
    });
  }
  const applyAge = mode !== "redraft";
  // Sleeper rosters already contain picks once a draft completes, so take this draft's
  // picks out for the view before the draft and add them back by roster.
  const beforeRosters = withoutPlayers(leagueRosters, new Set(picks.map((p) => p.player_id)));
  const rank = (rosters: readonly TeamRoster[]) =>
    rankRosterPositions(
      computeLeagueStrengths(rosters, players, rosterPositions, applyAge),
      userRosterId,
    );
  return {
    active: true,
    needs: rank(mergeRostersWithPicks(beforeRosters, picks)),
    beforeDraft: rank(beforeRosters),
  };
}
