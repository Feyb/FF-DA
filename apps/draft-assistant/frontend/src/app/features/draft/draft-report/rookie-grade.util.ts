/**
 * Rookie draft grading (REQ-DG-11 to REQ-DG-16).
 *
 * A rookie draft adds a few prospects to full dynasty rosters, so grading a
 * starting lineup built from the picks alone is meaningless. Instead:
 *
 *   score = 50% value-for-slot  +  50% need fit      (league z-scores)
 *
 *   value-for-slot = Σ (pick value − value expected at that pick number)
 *                    expected = the N-th best value in the rookie pool
 *   need fit       = Σ_pos w_pos × (strength_after − strength_before)
 *                    w = 1 for positions that were a need before the draft
 *                    (bottom half of the league), 0.25 otherwise
 *
 * Each team also gets its league rank per position before and after the draft.
 * Without league rosters (Direct URL drafts) need fit is 0 for every team, so
 * the grade falls back to value-for-slot alone.
 */
import {
  GradedPick,
  GradePick,
  GradePlayer,
  GradeTeam,
  LetterGrade,
  letterGrade,
  pickLabel,
  zScores,
} from "./draft-grade.util";
import {
  computeLeagueStrengths,
  mergeRostersWithPicks,
  NEED_POSITIONS,
  NeedPosition,
  rankRosterPositions,
  StrengthPlayer,
  TeamRoster,
  withoutPlayers,
} from "../utils/roster-strength.util";

export const ROOKIE_VALUE_WEIGHT = 0.5;
export const ROOKIE_NEED_WEIGHT = 0.5;
/** Weight of strength gained at positions that were NOT a need. */
export const NON_NEED_GAIN_WEIGHT = 0.25;

export interface RookiePositionRank {
  position: NeedPosition;
  before: number;
  after: number;
  teams: number;
  wasNeed: boolean;
  isNeed: boolean;
}

export interface RookieTeamGrade {
  teamKey: string;
  name: string;
  isUser: boolean;
  picks: GradedPick[];
  /** Σ (value − expected value at the pick number). */
  slotSurplus: number;
  /** Weighted strength gained, need positions count fully. */
  needFit: number;
  valueZ: number;
  needZ: number;
  score: number;
  scoreZ: number;
  grade: LetterGrade;
  /** Empty without league rosters. */
  positionRanks: RookiePositionRank[];
  bestValue: GradedPick | null;
  biggestReach: GradedPick | null;
  summary: string;
}

export interface RookieGradeInput {
  teams: GradeTeam[];
  picks: GradePick[];
  /** Rookie-pool players (consensusRank inside the rookie pool). */
  players: ReadonlyMap<string, GradePlayer>;
  teamsCount: number;
  /** League rosters (may already contain this draft's picks); [] = unknown. */
  rosters: readonly TeamRoster[];
  /** Every player that can sit on a roster, veterans included. */
  strengthPlayers: ReadonlyMap<string, StrengthPlayer>;
  rosterPositions: readonly string[];
  applyAgeDiscount: boolean;
}

/** Value expected at each pick number: the N-th best value of the pool (1-based). */
export function expectedValueAtPick(poolValuesDesc: readonly number[], pickNo: number): number {
  if (poolValuesDesc.length === 0) return 0;
  return poolValuesDesc[Math.min(pickNo, poolValuesDesc.length) - 1];
}

const rosterIdFromKey = (key: string): number | null =>
  key.startsWith("r") && Number.isFinite(Number(key.slice(1))) ? Number(key.slice(1)) : null;

const ordinal = (n: number): string => {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};

/** One-line summary: biggest need filled, remaining weakest need, best value. */
export function buildRookieSummary(
  ranks: readonly RookiePositionRank[],
  bestValue: GradedPick | null,
): string {
  const parts: string[] = [];
  const filled = ranks
    .filter((r) => r.wasNeed && r.after < r.before)
    .sort((a, b) => b.before - b.after - (a.before - a.after))[0];
  if (filled) {
    parts.push(
      `improved ${filled.position} (${ordinal(filled.before)} → ${ordinal(filled.after)})`,
    );
  }
  const stillNeed = ranks
    .filter((r) => r.isNeed && r !== filled)
    .sort((a, b) => b.after - a.after)[0];
  if (stillNeed) parts.push(`still thin at ${stillNeed.position} (${ordinal(stillNeed.after)})`);
  if (bestValue) parts.push(`best value: ${bestValue.fullName} at ${bestValue.pickLabel}`);
  if (parts.length === 0) return "Drafted to consensus";
  const line = parts.join(", ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** Grade every team of a rookie draft; sorted by score (desc). */
export function gradeRookieDraft(input: RookieGradeInput): RookieTeamGrade[] {
  const { teams, players, teamsCount } = input;
  if (teams.length === 0) return [];

  const poolValuesDesc = [...players.values()]
    .map((p) => p.value)
    .filter((v): v is number => v !== null)
    .sort((a, b) => b - a);

  // ── Value for slot ──────────────────────────────────────────────────────────
  const picksByTeam = new Map<string, GradedPick[]>(teams.map((t) => [t.key, []]));
  const surplusByTeam = new Map<string, number>(teams.map((t) => [t.key, 0]));
  const keeperIds = new Set(input.picks.filter((p) => p.isKeeper).map((p) => p.playerId));
  for (const pick of [...input.picks].sort((a, b) => a.pickNo - b.pickNo)) {
    const teamPicks = picksByTeam.get(pick.teamKey);
    const player = players.get(pick.playerId);
    if (!teamPicks || !player) continue;
    const value = player.value ?? 0;
    teamPicks.push({
      playerId: player.playerId,
      fullName: player.fullName,
      position: player.position,
      pickNo: pick.pickNo,
      pickLabel: pickLabel(pick.round, pick.pickNo, teamsCount),
      value,
      consensusRank: player.consensusRank,
      pickDelta: player.consensusRank === null ? null : pick.pickNo - player.consensusRank,
    });
    if (!keeperIds.has(pick.playerId)) {
      surplusByTeam.set(
        pick.teamKey,
        (surplusByTeam.get(pick.teamKey) ?? 0) +
          value -
          expectedValueAtPick(poolValuesDesc, pick.pickNo),
      );
    }
  }

  // ── Need fit ────────────────────────────────────────────────────────────────
  const draftedIds = new Set(input.picks.map((p) => p.playerId));
  const beforeRosters = withoutPlayers(input.rosters, draftedIds);
  const pickLikes = input.picks
    .map((p) => ({ roster_id: rosterIdFromKey(p.teamKey), player_id: p.playerId }))
    .filter((p) => p.roster_id !== null);
  const afterRosters = mergeRostersWithPicks(beforeRosters, pickLikes);
  const hasRosters = beforeRosters.length >= 2;
  const before = hasRosters
    ? computeLeagueStrengths(
        beforeRosters,
        input.strengthPlayers,
        input.rosterPositions,
        input.applyAgeDiscount,
      )
    : new Map();
  const after = hasRosters
    ? computeLeagueStrengths(
        afterRosters,
        input.strengthPlayers,
        input.rosterPositions,
        input.applyAgeDiscount,
      )
    : new Map();

  const partial = teams.map((team) => {
    const rosterId = rosterIdFromKey(team.key);
    const picks = picksByTeam.get(team.key) ?? [];
    let needFit = 0;
    let positionRanks: RookiePositionRank[] = [];
    if (rosterId !== null && before.has(rosterId) && after.has(rosterId)) {
      const beforeRanks = rankRosterPositions(before, rosterId);
      const afterRanks = rankRosterPositions(after, rosterId);
      const b = before.get(rosterId)!;
      const a = after.get(rosterId)!;
      positionRanks = NEED_POSITIONS.map((pos) => {
        const br = beforeRanks.find((r) => r.position === pos)!;
        const ar = afterRanks.find((r) => r.position === pos)!;
        needFit += (br.isNeed ? 1 : NON_NEED_GAIN_WEIGHT) * (a[pos] - b[pos]);
        return {
          position: pos,
          before: br.leagueRank,
          after: ar.leagueRank,
          teams: ar.teams,
          wasNeed: br.isNeed,
          isNeed: ar.isNeed,
        };
      });
    }

    const judged = picks.filter((p) => p.pickDelta !== null && !keeperIds.has(p.playerId));
    const bestValue =
      judged
        .filter((p) => (p.pickDelta as number) > 0)
        .sort((x, y) => (y.pickDelta as number) - (x.pickDelta as number))[0] ?? null;
    const biggestReach =
      judged
        .filter((p) => (p.pickDelta as number) < 0)
        .sort((x, y) => (x.pickDelta as number) - (y.pickDelta as number))[0] ?? null;

    return {
      team,
      picks,
      slotSurplus: surplusByTeam.get(team.key) ?? 0,
      needFit,
      positionRanks,
      bestValue,
      biggestReach,
    };
  });

  const valueZ = zScores(partial.map((t) => t.slotSurplus));
  const needZ = zScores(partial.map((t) => t.needFit));
  const scores = partial.map((_, i) =>
    hasRosters ? ROOKIE_VALUE_WEIGHT * valueZ[i] + ROOKIE_NEED_WEIGHT * needZ[i] : valueZ[i],
  );
  const scoreZ = zScores(scores);

  return partial
    .map(
      (t, i): RookieTeamGrade => ({
        teamKey: t.team.key,
        name: t.team.name,
        isUser: t.team.isUser,
        picks: t.picks,
        slotSurplus: t.slotSurplus,
        needFit: t.needFit,
        valueZ: valueZ[i],
        needZ: needZ[i],
        score: scores[i],
        scoreZ: scoreZ[i],
        grade: letterGrade(scoreZ[i]),
        positionRanks: t.positionRanks,
        bestValue: t.bestValue,
        biggestReach: t.biggestReach,
        summary: buildRookieSummary(t.positionRanks, t.bestValue),
      }),
    )
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}
