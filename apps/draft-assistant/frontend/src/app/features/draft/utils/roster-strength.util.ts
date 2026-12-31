/**
 * Why needs are relative to the league: docs/adr/0008-rosters-are-judged-against-the-league.md
 */

export type NeedPosition = "QB" | "RB" | "WR" | "TE";
export const NEED_POSITIONS: readonly NeedPosition[] = ["QB", "RB", "WR", "TE"];

export const AGE_DISCOUNT_START: Readonly<Record<NeedPosition, number>> = {
  QB: 33,
  RB: 27,
  WR: 29,
  TE: 30,
};
export const AGE_DISCOUNT_PER_YEAR = 0.15;
export const AGE_DISCOUNT_FLOOR = 0.5;

export const DEFAULT_STRENGTH_ROSTER = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"];

export interface StrengthPlayer {
  playerId: string;
  position: string;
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
  strength: number;
  leagueRank: number;
  teams: number;
  leagueMedian: number;
  isNeed: boolean;
  rankFraction: number;
}

const isNeedPosition = (pos: string): pos is NeedPosition =>
  (NEED_POSITIONS as readonly string[]).includes(pos);

export function ageMultiplier(position: string, age: number | null): number {
  if (!isNeedPosition(position) || age === null || !Number.isFinite(age)) return 1;
  const start = AGE_DISCOUNT_START[position];
  if (age < start) return 1;
  const years = Math.floor(age) - start + 1;
  return Math.max(AGE_DISCOUNT_FLOOR, 1 - AGE_DISCOUNT_PER_YEAR * years);
}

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
  for (const pos of NEED_POSITIONS) depth[pos] += 1;
  return depth;
}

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

export function smartNeedSignals(need: PositionNeed): { needBoost: number; surplus: number } {
  return {
    needBoost: Math.max(0, need.rankFraction - 0.5) * 2,
    surplus: Math.max(0, 0.5 - need.rankFraction) * 2,
  };
}

export function smartNeedTerm(need: PositionNeed | undefined, alpha: number, beta: number): number {
  if (!need) return 0;
  const { needBoost, surplus } = smartNeedSignals(need);
  return alpha * needBoost - beta * surplus * 0.5;
}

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

export function withoutPlayers(
  rosters: readonly TeamRoster[],
  removed: ReadonlySet<string>,
): TeamRoster[] {
  return rosters.map((r) => ({
    rosterId: r.rosterId,
    playerIds: r.playerIds.filter((id) => !removed.has(id)),
  }));
}
