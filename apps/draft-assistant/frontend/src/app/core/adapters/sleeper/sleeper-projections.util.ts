/**
 * Defensive parser for Sleeper's unofficial weekly projections endpoint (REQ-SS-02).
 *
 * Known shapes:
 *  - `https://api.sleeper.app/projections/nfl/{season}/{week}?…` → array of
 *    `{ player_id, team, opponent, stats: { pts_half_ppr, pass_yd, … } }`
 *  - `https://api.sleeper.app/v1/projections/nfl/regular/{season}/{week}` →
 *    `{ [player_id]: { pts_half_ppr, pass_yd, … } }`
 * Anything else yields an empty map.
 */

export interface SleeperWeeklyProjection {
  playerId: string;
  team: string | null;
  opponent: string | null;
  stats: Record<string, number>;
}

export function parseSleeperProjections(raw: unknown): Map<string, SleeperWeeklyProjection> {
  const result = new Map<string, SleeperWeeklyProjection>();
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!isRecord(entry)) continue;
      const playerId = entry["player_id"];
      if (typeof playerId !== "string" && typeof playerId !== "number") continue;
      const id = String(playerId);
      result.set(id, {
        playerId: id,
        team: asString(entry["team"]),
        opponent: asString(entry["opponent"]),
        stats: numericStats(entry["stats"]),
      });
    }
  } else if (isRecord(raw)) {
    for (const [id, stats] of Object.entries(raw)) {
      if (!isRecord(stats)) continue;
      result.set(id, { playerId: id, team: null, opponent: null, stats: numericStats(stats) });
    }
  }
  return result;
}

/**
 * Teams with a game this week, derived from projection opponents.
 * Returns null when the payload carries no opponent info (bye cannot be inferred).
 */
export function teamsWithGames(
  projections: ReadonlyMap<string, SleeperWeeklyProjection>,
): Set<string> | null {
  const teams = new Set<string>();
  for (const p of projections.values()) {
    if (p.team && p.opponent) {
      teams.add(p.team);
      teams.add(p.opponent);
    }
  }
  return teams.size > 0 ? teams : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function numericStats(value: unknown): Record<string, number> {
  const stats: Record<string, number> = {};
  if (!isRecord(value)) return stats;
  for (const [key, v] of Object.entries(value)) {
    if (typeof v === "number" && Number.isFinite(v)) stats[key] = v;
  }
  return stats;
}
