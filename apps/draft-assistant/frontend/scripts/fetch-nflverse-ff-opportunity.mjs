/**
 * Weighted opportunity of the latest finished regular season.
 *
 *   weighted_opportunity = 0.5 × carries + targets
 *
 * Source: stats_player/stats_player_reg_{season}.csv
 * Output: src/assets/nflverse/ff-opportunity.json
 * Usage: node scripts/fetch-nflverse-ff-opportunity.mjs
 */
import { fetchRows, loadSleeperIds, num, runWhenStarted, writeAsset } from "./lib/nflverse.mjs";
import { latestFinishedSeason } from "./lib/season.mjs";

export function buildOpportunity(rows, ids) {
  return rows
    .filter((row) => row.season_type === "REG" && ids.byGsis.has(row.player_id))
    .map((row) => ({
      player_id: ids.byGsis.get(row.player_id),
      season: Number(row.season),
      weighted_opportunity: 0.5 * (num(row.carries) ?? 0) + (num(row.targets) ?? 0),
    }));
}

runWhenStarted(import.meta.url, async () => {
  const season = latestFinishedSeason();
  const [ids, rows] = await Promise.all([
    loadSleeperIds(),
    fetchRows(`stats_player/stats_player_reg_${season}.csv`),
  ]);
  await writeAsset("ff-opportunity.json", buildOpportunity(rows, ids));
});
