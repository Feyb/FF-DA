import type { SleeperCatalogPlayer } from "../../src/app/core/models";
import type { Recordings } from "./recordings";

export const SLEEPER = "https://api.sleeper.app/v1";

export interface RecordedPlayer extends SleeperCatalogPlayer {
  player_id: string;
  full_name: string;
  position: string;
}

/** The recorded players, best dynasty value first. */
export function allPlayers(data: Recordings): RecordedPlayer[] {
  return Object.values(data.get<Record<string, RecordedPlayer>>(`${SLEEPER}/players/nfl`)!);
}

export function playerNamed(data: Recordings, name: string): RecordedPlayer {
  const player = allPlayers(data).find((p) => p.full_name === name);
  if (!player) throw new Error(`"${name}" is not in e2e/recordings (api.sleeper.app players/nfl)`);
  return player;
}

/**
 * Rows for a ranking file, in the order of the names:
 * `data.set("assets/ffc/adp-ppr-12team.json", rankedRows(data, names, (rank) => ({ adp: rank })))`
 */
export function rankedRows<T extends object>(
  data: Recordings,
  names: string[],
  fields: (rank: number) => T,
): (T & { playerName: string; sleeperId: string; position: string; team: string | null })[] {
  return names.map((name, index) => {
    const player = playerNamed(data, name);
    return {
      playerName: player.full_name,
      sleeperId: player.player_id,
      position: player.position,
      team: player.team ?? null,
      ...fields(index + 1),
    };
  });
}
