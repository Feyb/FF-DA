/**
 * Fetch the nflverse rosters: the bridge from GSIS and PFR IDs to Sleeper IDs.
 *
 * Source: rosters/roster_{season}.csv (this season and the three before it, so that players
 *         without a team this season are still matched)
 * Output: src/assets/nflverse/rosters.json, read by the other nflverse scripts
 * Usage: node scripts/fetch-nflverse-rosters.mjs
 */
import { fetchRows, runWhenStarted, writeAsset } from "./lib/nflverse.mjs";
import { nflSeason } from "./lib/season.mjs";

/** One entry per Sleeper ID. `rows` must start with the newest season, which wins. */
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
