import { playerNamed } from "./players";
import type { Recordings } from "./recordings";

/** The player details ask for these. Sleeper answers like this for a season without a game. */
export function addEmptyWeeklyStats(data: Recordings, name: string): void {
  const weeks = Array.from({ length: 18 }, (_, i) => [String(i + 1), null]);
  const { player_id } = playerNamed(data, name);
  data.set(
    `https://api.sleeper.com/stats/nfl/player/${player_id}`,
    Object.fromEntries(weeks) as Record<string, null>,
  );
}
