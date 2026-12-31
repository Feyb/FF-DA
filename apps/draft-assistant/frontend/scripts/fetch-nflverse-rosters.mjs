/**
 * The three seasons before this one are included, so that players without a team this season
 * still match.
 */
import { fetchRows, runWhenStarted, writeAsset } from "./lib/nflverse.mjs";
import { nflSeason } from "./lib/season.mjs";

/** `rows` must start with the newest season, because the first entry per player wins. */
export function buildRosters(rows) {
  const byPlayer = new Map();
  for (const row of rows) {
    if (!row.sleeper_id) continue;
    const known = byPlayer.get(row.sleeper_id);
    if (known) {
      known.gsis_id ||= row.gsis_id;
      known.pfr_id ||= row.pfr_id;
      continue;
    }
    byPlayer.set(row.sleeper_id, {
      player_id: row.sleeper_id,
      gsis_id: row.gsis_id,
      pfr_id: row.pfr_id,
      full_name: row.full_name,
      position: row.position,
      team: row.team,
      season: Number(row.season),
    });
  }
  return [...byPlayer.values()];
}

runWhenStarted(import.meta.url, async () => {
  const season = nflSeason();
  const files = await Promise.all(
    [0, 1, 2, 3].map((ago) => fetchRows(`rosters/roster_${season - ago}.csv`)),
  );
  await writeAsset("rosters.json", buildRosters(files.flat()));
});
