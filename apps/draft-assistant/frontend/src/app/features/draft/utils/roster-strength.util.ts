/**
 * Smart roster needs — league-relative position strength (REQ-SN2-01 to REQ-SN2-09).
 *
 * Slot counting ("2/2 RB filled") says nothing once a roster is full, which is
 * always the case in a dynasty rookie draft. Instead every team's position
 * groups are valued and ranked against the rest of the league:
 *
 *   strength(team, pos) = Σ value of the top `depth[pos]` players at pos
 *   depth[pos]          = fixed starter slots + flex share + 1 backup
 *   value               = consensus BaseValue × age discount (dynasty only)
 *
 * A position is a NEED when the team ranks in the bottom half of the league.
 * Everything here is framework-free so it can be unit-tested in isolation.
 */

export type NeedPosition = "QB" | "RB" | "WR" | "TE";
export const NEED_POSITIONS: readonly NeedPosition[] = ["QB", "RB", "WR", "TE"];

/** Age at which a player starts losing dynasty value, per position. */
export const AGE_DISCOUNT_START: Readonly<Record<NeedPosition, number>> = {
  QB: 33,
  RB: 27,
  WR: 29,
  TE: 30,
};
/** Value lost per year from the start age (inclusive). */
export const AGE_DISCOUNT_PER_YEAR = 0.15;
/** Floor of the age multiplier. */
export const AGE_DISCOUNT_FLOOR = 0.5;

/** Lineup used when the league's roster_positions are unknown. */
export const DEFAULT_STRENGTH_ROSTER = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"];

export interface StrengthPlayer {
  playerId: string;
  position: string;
  /** Consensus BaseValue (0-100); null = unranked (counts as 0). */
  value: number | null;
  age: number | null;
}

export interface TeamRoster {
  rosterId: number;
  playerIds: readonly string[];
}

export type PositionStrength = Record<NeedPosition, number>;

export interface PositionNeed {
  position: NeedPosition;
  /** Sum of the counted players' (age-discounted) value. */
  strength: number;
  /** 1 = strongest in the league. */
  leagueRank: number;
  teams: number;
  leagueMedian: number;
  /** Bottom half of the league → need. */
  isNeed: boolean;
  /** 0 = league best, 1 = league worst. */
  rankFraction: number;
}

const isNeedPosition = (pos: string): pos is NeedPosition =>
  (NEED_POSITIONS as readonly string[]).includes(pos);

/** Multiplier applied to a player's value for age (1 below the start age). */
export function ageMultiplier(position: string, age: number | null): number {
  if (!isNeedPosition(position) || age === null || !Number.isFinite(age)) return 1;
  const start = AGE_DISCOUNT_START[position];
  if (age < start) return 1;
  const years = Math.floor(age) - start + 1;
  return Math.max(AGE_DISCOUNT_FLOOR, 1 - AGE_DISCOUNT_PER_YEAR * years);
}

/**
 * Players counted per position: fixed starters + flex share + 1 backup.
 * FLEX / WRRB_FLEX add one RB and one WR, REC_FLEX one WR, SUPER_FLEX one QB.
 */
export function strengthDepth(rosterPositions: readonly string[]): PositionStrength {
  const slots = rosterPositions.length > 0 ? rosterPositions : DEFAULT_STRENGTH_ROSTER;
  const depth: PositionStrength = { QB: 0, RB: 0, WR: 0, TE: 0 };
  for (const slot of slots) {
    if (isNeedPosition(slot)) depth[slot] += 1;
    else if (slot === "FLEX" || slot === "WRRB_FLEX") {
      depth.RB += 1;
      depth.WR += 1;
    } else if (slot === "REC_FLEX") depth.WR += 1;
    else if (slot === "SUPER_FLEX") depth.QB += 1;
  }
  for (const pos of NEED_POSITIONS) depth[pos] += 1; // one backup
  return depth;
}

/** Strength of each position group for one roster. */
export function positionStrength(
  playerIds: readonly string[],
  players: ReadonlyMap<string, StrengthPlayer>,
  depth: PositionStrength,
  applyAgeDiscount: boolean,
): PositionStrength {
  const byPos: Record<NeedPosition, number[]> = { QB: [], RB: [], WR: [], TE: [] };
  for (const id of new Set(playerIds)) {
    const p = players.get(id);
    if (!p || !isNeedPosition(p.position)) continue;
    const base = p.value ?? 0;
    byPos[p.position].push(applyAgeDiscount ? base * ageMultiplier(p.position, p.age) : base);
  }
  const out: PositionStrength = { QB: 0, RB: 0, WR: 0, TE: 0 };
  for (const pos of NEED_POSITIONS) {
    out[pos] = byPos[pos]
      .sort((a, b) => b - a)
      .slice(0, depth[pos])
      .reduce((s, v) => s + v, 0);
  }
  return out;
}

/** Position strength for every roster in the league. */
export function computeLeagueStrengths(
  rosters: readonly TeamRoster[],
  players: ReadonlyMap<string, StrengthPlayer>,
  rosterPositions: readonly string[],
  applyAgeDiscount: boolean,
): Map<number, PositionStrength> {
  const depth = strengthDepth(rosterPositions);
  const out = new Map<number, PositionStrength>();
  for (const r of rosters) {
    out.set(r.rosterId, positionStrength(r.playerIds, players, depth, applyAgeDiscount));
  }
  return out;
}

const median = (values: readonly number[]): number => {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
};

/**
 * League rank of each position group for one roster, weakest first.
 * Ties share the better rank. Returns [] when the roster is unknown or the
 * league has fewer than 2 teams.
 */
export function rankRosterPositions(
  strengths: ReadonlyMap<number, PositionStrength>,
  rosterId: number,
): PositionNeed[] {
  const mine = strengths.get(rosterId);
  const teams = strengths.size;
  if (!mine || teams < 2) return [];
  const all = [...strengths.values()];
  return NEED_POSITIONS.map((position): PositionNeed => {
    const values = all.map((s) => s[position]);
    const strength = mine[position];
    const leagueRank = 1 + values.filter((v) => v > strength + 1e-9).length;
    return {
      position,
      strength,
      leagueRank,
      teams,
      leagueMedian: median(values),
      isNeed: leagueRank > teams / 2,
      rankFraction: (leagueRank - 1) / (teams - 1),
    };
  }).sort((a, b) => b.rankFraction - a.rankFraction || a.strength - b.strength);
}

/**
 * Smart NeedMultiplier input per position, both in [0, 1]:
 *   needBoost  — how deep into the bottom half the position sits,
 *   surplus    — how deep into the top half (stacked position).
 */
export function smartNeedSignals(need: PositionNeed): { needBoost: number; surplus: number } {
  return {
    needBoost: Math.max(0, need.rankFraction - 0.5) * 2,
    surplus: Math.max(0, 0.5 - need.rankFraction) * 2,
  };
}

/**
 * Smart NeedMultiplier: clamp(1 + α·needBoost − β·surplus·0.5, min, max).
 * Only the need term changes vs slot mode; the caller keeps γ/δ terms.
 */
export function smartNeedTerm(need: PositionNeed | undefined, alpha: number, beta: number): number {
  if (!need) return 0;
  const { needBoost, surplus } = smartNeedSignals(need);
  return alpha * needBoost - beta * surplus * 0.5;
}

/** Union of each roster's players and the players it picked in the current draft. */
export function mergeRostersWithPicks(
  rosters: readonly TeamRoster[],
  picks: readonly { roster_id?: number | null; player_id?: string | null }[],
): TeamRoster[] {
  const byId = new Map<number, Set<string>>();
  for (const r of rosters) byId.set(r.rosterId, new Set(r.playerIds));
  for (const p of picks) {
    if (typeof p.roster_id !== "number" || !p.player_id) continue;
    const set = byId.get(p.roster_id) ?? new Set<string>();
    set.add(p.player_id);
    byId.set(p.roster_id, set);
  }
  return [...byId.entries()].map(([rosterId, ids]) => ({ rosterId, playerIds: [...ids] }));
}

/** Rosters with the given players removed (pre-draft state). */
export function withoutPlayers(
  rosters: readonly TeamRoster[],
  removed: ReadonlySet<string>,
): TeamRoster[] {
  return rosters.map((r) => ({
    rosterId: r.rosterId,
    playerIds: r.playerIds.filter((id) => !removed.has(id)),
  }));
}
