import { slotEligibility, solveLineup } from "../../../core/utils/lineup-solver.util";

export type GradePosition = "QB" | "RB" | "WR" | "TE";

export const GRADE_POSITIONS: readonly GradePosition[] = ["QB", "RB", "WR", "TE"];

const GRADED_SLOTS = ["QB", "RB", "WR", "TE", "REC_FLEX", "WRRB_FLEX", "FLEX", "SUPER_FLEX"];

export const LINEUP_WEIGHT = 0.6;
export const VALUE_WEIGHT = 0.4;

export type LetterGrade = "A+" | "A" | "A-" | "B+" | "B" | "B-" | "C+" | "C" | "C-" | "D" | "F";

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

export const POSITION_STRENGTH_Z = 0.75;

export interface GradeTeam {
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
  value: number | null;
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
  valueByPosition: Record<GradePosition, number>;
  bestValue: GradedPick | null;
  biggestReach: GradedPick | null;
  lineupZ: number;
  valueZ: number;
  score: number;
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

export function pickLabel(round: number, pickNo: number, teamsCount: number): string {
  const teams = Math.max(1, teamsCount);
  const within = ((pickNo - 1) % teams) + 1;
  return `${round}.${String(within).padStart(Math.max(2, String(teams).length), "0")}`;
}

/**
 * The distance counts relative to the pick number, because 10 places at pick 20 mean more than 30
 * places at pick 180. Keepers were not drafted at a market price and are left out.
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

export function findValueAndReach(
  picks: readonly GradedPick[],
  keeperIds: ReadonlySet<string>,
  teamsCount: number,
): { bestValue: GradedPick | null; biggestReach: GradedPick | null } {
  const relative = (p: GradedPick): number =>
    (p.pickDelta as number) / Math.max(p.pickNo, teamsCount);
  let bestValue: GradedPick | null = null;
  let biggestReach: GradedPick | null = null;
  for (const p of [...picks].sort((a, b) => a.pickNo - b.pickNo)) {
    if (p.pickDelta === null || keeperIds.has(p.playerId)) continue;
    const delta = relative(p);
    if (delta > 0 && (bestValue === null || delta > relative(bestValue))) bestValue = p;
    if (delta < 0 && (biggestReach === null || delta < relative(biggestReach))) biggestReach = p;
  }
  return { bestValue, biggestReach };
}

export function isDraftReportAvailable(pickCount: number, teamsCount: number): boolean {
  return teamsCount > 0 && pickCount >= teamsCount;
}

export function gradedStarterSlots(rosterPositions: readonly string[]): string[] {
  return GRADED_SLOTS.flatMap((slot) =>
    rosterPositions.filter((rp) => rp === slot).map(() => slot),
  );
}

export function buildStartingLineup(
  players: readonly {
    playerId: string;
    fullName: string;
    position: GradePosition;
    value: number;
  }[],
  rosterPositions: readonly string[],
): LineupSlot[] {
  const slots = gradedStarterSlots(rosterPositions);
  const picks = solveLineup(
    slots,
    [...players].sort((a, b) => b.value - a.value),
  );
  return slots.map((slot, i) => {
    const pick = picks[i];
    return {
      slot,
      playerId: pick?.playerId ?? null,
      fullName: pick?.fullName ?? null,
      position: pick?.position ?? null,
      value: pick?.value ?? 0,
    };
  });
}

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

const POSITION_ROOM_LABEL: Record<GradePosition, string> = {
  QB: "QB room",
  RB: "RB room",
  WR: "WR corps",
  TE: "TE room",
};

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

export function gradeDraft(input: DraftGradeInput): TeamDraftGrade[] {
  const { teams, players, rosterPositions, teamsCount } = input;
  if (teams.length === 0) return [];

  const slots = gradedStarterSlots(rosterPositions);
  const neededPositions = GRADE_POSITIONS.filter((pos) =>
    slots.some((slot) => slotEligibility(slot)?.includes(pos)),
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

    return {
      team,
      picks,
      lineup,
      balance: positionalBalance(lineup),
      valueByPosition,
      totalValue: picks.reduce((sum, p) => sum + p.value, 0),
      lineupStrength: lineup.reduce((sum, s) => sum + s.value, 0),
      ...findValueAndReach(picks, keeperIds, teamsCount),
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
