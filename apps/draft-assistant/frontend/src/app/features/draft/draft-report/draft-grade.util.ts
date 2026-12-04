/**
 * Draft Report & Grades — pure scoring functions (REQ-DG-03 to REQ-DG-09).
 *
 * Everything here is framework-free so it can be unit-tested in isolation.
 * The report component feeds it Sleeper picks + consensus BaseValues from the
 * Draft page's WCS pipeline (DraftStore.baseValueByPlayer).
 */

export type GradePosition = "QB" | "RB" | "WR" | "TE";

export const GRADE_POSITIONS: readonly GradePosition[] = ["QB", "RB", "WR", "TE"];

/** Starter slots the grader fills; everything else (K, DEF, IDP, BN, IR, TAXI) is ignored. */
export const GRADED_SLOT_ELIGIBILITY: Readonly<Record<string, readonly GradePosition[]>> = {
  QB: ["QB"],
  RB: ["RB"],
  WR: ["WR"],
  TE: ["TE"],
  REC_FLEX: ["WR", "TE"],
  WRRB_FLEX: ["WR", "RB"],
  FLEX: ["RB", "WR", "TE"],
  SUPER_FLEX: ["QB", "RB", "WR", "TE"],
};

/** Fill order: fixed slots first, then flex slots from most to least restrictive. */
const SLOT_FILL_ORDER = ["QB", "RB", "WR", "TE", "REC_FLEX", "WRRB_FLEX", "FLEX", "SUPER_FLEX"];

/** Weights of the overall score (REQ-DG-06). */
export const LINEUP_WEIGHT = 0.6;
export const VALUE_WEIGHT = 0.4;

export type LetterGrade = "A+" | "A" | "A-" | "B+" | "B" | "B-" | "C+" | "C" | "C-" | "D" | "F";

/**
 * Letter-grade cutoffs on the league-standardised overall score (REQ-DG-07).
 * First entry whose `min` the z-score reaches wins; anything below the last is F.
 */
export const GRADE_CUTOFFS: readonly { grade: LetterGrade; min: number }[] = [
  { grade: "A+", min: 1.5 },
  { grade: "A", min: 1.0 },
  { grade: "A-", min: 0.7 },
  { grade: "B+", min: 0.4 },
  { grade: "B", min: 0.1 },
  { grade: "B-", min: -0.2 },
  { grade: "C+", min: -0.5 },
  { grade: "C", min: -0.8 },
  { grade: "C-", min: -1.1 },
  { grade: "D", min: -1.5 },
];

/** |z| at or above which a position group counts as "strong" / "thin" in the summary. */
export const POSITION_STRENGTH_Z = 0.75;

export interface GradeTeam {
  /** Stable team key (roster_id, or draft slot when roster ids are unknown). */
  key: string;
  name: string;
  isUser: boolean;
}

export interface GradePick {
  teamKey: string;
  playerId: string;
  pickNo: number;
  round: number;
  isKeeper?: boolean;
}

export interface GradePlayer {
  playerId: string;
  fullName: string;
  position: GradePosition;
  /** Consensus BaseValue (0-100); null when no source ranks the player. */
  value: number | null;
  /** 1-based consensus rank inside the draft's player pool; null when unranked. */
  consensusRank: number | null;
}

export interface GradedPick {
  playerId: string;
  fullName: string;
  position: GradePosition;
  pickNo: number;
  pickLabel: string;
  value: number;
  consensusRank: number | null;
  /** pickNo − consensusRank. Positive = drafted later than consensus (value), negative = reach. */
  pickDelta: number | null;
}

export interface LineupSlot {
  slot: string;
  playerId: string | null;
  fullName: string | null;
  position: GradePosition | null;
  value: number;
}

export interface PositionBalance {
  /** Fixed starter slot label (QB/RB/WR/TE) or FLEX-type label. */
  slot: string;
  needed: number;
  filled: number;
}

export interface TeamDraftGrade {
  teamKey: string;
  name: string;
  isUser: boolean;
  picks: GradedPick[];
  totalValue: number;
  lineupStrength: number;
  lineup: LineupSlot[];
  balance: PositionBalance[];
  /** Sum of drafted value per position (all picks, not only starters). */
  valueByPosition: Record<GradePosition, number>;
  bestValue: GradedPick | null;
  biggestReach: GradedPick | null;
  lineupZ: number;
  valueZ: number;
  /** 0.6 × lineupZ + 0.4 × valueZ. */
  score: number;
  /** score standardised across the league; drives the letter grade. */
  scoreZ: number;
  grade: LetterGrade;
  summary: string;
}

export interface DraftGradeInput {
  teams: GradeTeam[];
  picks: GradePick[];
  players: ReadonlyMap<string, GradePlayer>;
  rosterPositions: readonly string[];
  teamsCount: number;
}

// ── Generic helpers ──────────────────────────────────────────────────────────

/** Population z-scores; all zeros when the spread is 0 or there are < 2 values. */
export function zScores(values: readonly number[]): number[] {
  if (values.length < 2) return values.map(() => 0);
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  const sd = Math.sqrt(variance);
  if (sd < 1e-9) return values.map(() => 0);
  return values.map((v) => (v - mean) / sd);
}

export function letterGrade(z: number): LetterGrade {
  for (const cutoff of GRADE_CUTOFFS) {
    if (z >= cutoff.min) return cutoff.grade;
  }
  return "F";
}

/** "4.07" style pick label (round.pick-in-round, zero-padded to the team count's width). */
export function pickLabel(round: number, pickNo: number, teamsCount: number): string {
  const teams = Math.max(1, teamsCount);
  const within = ((pickNo - 1) % teams) + 1;
  return `${round}.${String(within).padStart(Math.max(2, String(teams).length), "0")}`;
}

/**
 * Rank a player pool by consensus value (desc), 1-based. Ties keep input order.
 * Players without a value are left out.
 */
export function buildConsensusRanks(
  pool: readonly { playerId: string; value: number | null }[],
): Map<string, number> {
  const ranked = pool
    .filter((p): p is { playerId: string; value: number } => p.value !== null)
    .map((p, index) => ({ ...p, index }))
    .sort((a, b) => b.value - a.value || a.index - b.index);
  const out = new Map<string, number>();
  ranked.forEach((p, i) => out.set(p.playerId, i + 1));
  return out;
}

/** True once at least one full round (teamsCount picks) has been made (REQ-DG-01). */
export function isDraftReportAvailable(pickCount: number, teamsCount: number): boolean {
  return teamsCount > 0 && pickCount >= teamsCount;
}

// ── Lineup ───────────────────────────────────────────────────────────────────

/** Graded starter slots from league.roster_positions (K/DEF/IDP/BN/IR dropped). */
export function gradedStarterSlots(rosterPositions: readonly string[]): string[] {
  return SLOT_FILL_ORDER.flatMap((slot) =>
    rosterPositions.filter((rp) => rp === slot).map(() => slot),
  );
}

/**
 * Greedy starting lineup: fixed slots take the best player at their position,
 * then REC_FLEX → WRRB_FLEX → FLEX → SUPER_FLEX take the best remaining eligible.
 * Empty slots contribute 0 value.
 */
export function buildStartingLineup(
  players: readonly {
    playerId: string;
    fullName: string;
    position: GradePosition;
    value: number;
  }[],
  rosterPositions: readonly string[],
): LineupSlot[] {
  const pool = [...players].sort((a, b) => b.value - a.value);
  const used = new Set<string>();
  return gradedStarterSlots(rosterPositions).map((slot) => {
    const eligible = GRADED_SLOT_ELIGIBILITY[slot];
    const pick = pool.find((p) => !used.has(p.playerId) && eligible.includes(p.position));
    if (!pick) return { slot, playerId: null, fullName: null, position: null, value: 0 };
    used.add(pick.playerId);
    return {
      slot,
      playerId: pick.playerId,
      fullName: pick.fullName,
      position: pick.position,
      value: pick.value,
    };
  });
}

/** Starters filled vs needed, grouped by slot label in fill order (REQ-DG-04). */
export function positionalBalance(lineup: readonly LineupSlot[]): PositionBalance[] {
  const bySlot = new Map<string, PositionBalance>();
  for (const s of lineup) {
    const entry = bySlot.get(s.slot) ?? { slot: s.slot, needed: 0, filled: 0 };
    entry.needed += 1;
    if (s.playerId !== null) entry.filled += 1;
    bySlot.set(s.slot, entry);
  }
  return [...bySlot.values()];
}

// ── Summary ──────────────────────────────────────────────────────────────────

const POSITION_ROOM_LABEL: Record<GradePosition, string> = {
  QB: "QB room",
  RB: "RB room",
  WR: "WR corps",
  TE: "TE room",
};

/**
 * Rule-based one-line summary (REQ-DG-08):
 *  - "Strong {pos}" for the best position group with z ≥ 0.75,
 *  - "thin at {pos}" for an unfilled fixed starter slot, else the weakest
 *    needed position group with z ≤ −0.75,
 *  - "best value: {name} at {pick}" when a value pick exists.
 * Falls back to "Balanced draft".
 */
export function buildTeamSummary(input: {
  positionZ: Partial<Record<GradePosition, number>>;
  balance: readonly PositionBalance[];
  neededPositions: readonly GradePosition[];
  bestValue: GradedPick | null;
}): string {
  const parts: string[] = [];

  const ranked = input.neededPositions
    .map((pos) => ({ pos, z: input.positionZ[pos] ?? 0 }))
    .sort((a, b) => b.z - a.z);
  const strongest = ranked[0];
  if (strongest && strongest.z >= POSITION_STRENGTH_Z) {
    parts.push(`strong ${POSITION_ROOM_LABEL[strongest.pos]}`);
  }

  const unfilled = input.balance.find(
    (b) => (GRADE_POSITIONS as readonly string[]).includes(b.slot) && b.filled < b.needed,
  );
  const weakest = ranked[ranked.length - 1];
  if (unfilled) {
    parts.push(`no starting ${unfilled.slot}`);
  } else if (weakest && weakest !== strongest && weakest.z <= -POSITION_STRENGTH_Z) {
    parts.push(`thin at ${weakest.pos}`);
  }

  if (input.bestValue) {
    parts.push(`best value: ${input.bestValue.fullName} at ${input.bestValue.pickLabel}`);
  }

  if (parts.length === 0) return "Balanced draft";
  const line = parts.join(", ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

// ── Main entry point ─────────────────────────────────────────────────────────

/**
 * Grade every team in the draft and return them sorted by overall score (desc).
 * Picks of players outside the graded pool (K, DEF, IDP, unknown ids) are ignored.
 */
export function gradeDraft(input: DraftGradeInput): TeamDraftGrade[] {
  const { teams, players, rosterPositions, teamsCount } = input;
  if (teams.length === 0) return [];

  const slots = gradedStarterSlots(rosterPositions);
  const neededPositions = GRADE_POSITIONS.filter((pos) =>
    slots.some((slot) => GRADED_SLOT_ELIGIBILITY[slot].includes(pos)),
  );

  const picksByTeam = new Map<string, GradedPick[]>(teams.map((t) => [t.key, []]));
  const keeperIds = new Set<string>();
  for (const pick of [...input.picks].sort((a, b) => a.pickNo - b.pickNo)) {
    const teamPicks = picksByTeam.get(pick.teamKey);
    const player = players.get(pick.playerId);
    if (!teamPicks || !player) continue;
    if (pick.isKeeper) keeperIds.add(pick.playerId);
    teamPicks.push({
      playerId: player.playerId,
      fullName: player.fullName,
      position: player.position,
      pickNo: pick.pickNo,
      pickLabel: pickLabel(pick.round, pick.pickNo, teamsCount),
      value: player.value ?? 0,
      consensusRank: player.consensusRank,
      pickDelta: player.consensusRank === null ? null : pick.pickNo - player.consensusRank,
    });
  }

  const partial = teams.map((team) => {
    const picks = picksByTeam.get(team.key) ?? [];
    const lineup = buildStartingLineup(picks, rosterPositions);
    const valueByPosition: Record<GradePosition, number> = { QB: 0, RB: 0, WR: 0, TE: 0 };
    for (const p of picks) valueByPosition[p.position] += p.value;

    // Keepers were not drafted at a market price, so they never count as value/reach.
    const judged = picks.filter((p) => p.pickDelta !== null && !keeperIds.has(p.playerId));
    let bestValue: GradedPick | null = null;
    let biggestReach: GradedPick | null = null;
    for (const p of judged) {
      const delta = p.pickDelta as number;
      if (delta > 0 && (bestValue === null || delta > (bestValue.pickDelta as number))) {
        bestValue = p;
      }
      if (delta < 0 && (biggestReach === null || delta < (biggestReach.pickDelta as number))) {
        biggestReach = p;
      }
    }

    return {
      team,
      picks,
      lineup,
      balance: positionalBalance(lineup),
      valueByPosition,
      totalValue: picks.reduce((sum, p) => sum + p.value, 0),
      lineupStrength: lineup.reduce((sum, s) => sum + s.value, 0),
      bestValue,
      biggestReach,
    };
  });

  const lineupZ = zScores(partial.map((t) => t.lineupStrength));
  const valueZ = zScores(partial.map((t) => t.totalValue));
  const scores = partial.map((_, i) => LINEUP_WEIGHT * lineupZ[i] + VALUE_WEIGHT * valueZ[i]);
  const scoreZ = zScores(scores);
  const positionZ = new Map<GradePosition, number[]>(
    GRADE_POSITIONS.map((pos) => [pos, zScores(partial.map((t) => t.valueByPosition[pos]))]),
  );

  return partial
    .map((t, i): TeamDraftGrade => {
      const teamPositionZ: Partial<Record<GradePosition, number>> = {};
      for (const pos of GRADE_POSITIONS) teamPositionZ[pos] = positionZ.get(pos)?.[i] ?? 0;
      return {
        teamKey: t.team.key,
        name: t.team.name,
        isUser: t.team.isUser,
        picks: t.picks,
        totalValue: t.totalValue,
        lineupStrength: t.lineupStrength,
        lineup: t.lineup,
        balance: t.balance,
        valueByPosition: t.valueByPosition,
        bestValue: t.bestValue,
        biggestReach: t.biggestReach,
        lineupZ: lineupZ[i],
        valueZ: valueZ[i],
        score: scores[i],
        scoreZ: scoreZ[i],
        grade: letterGrade(scoreZ[i]),
        summary: buildTeamSummary({
          positionZ: teamPositionZ,
          balance: t.balance,
          neededPositions,
          bestValue: t.bestValue,
        }),
      };
    })
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
