/**
 * Fetch Next Gen Stats season totals of the latest finished regular season.
 *
 * Sources: nextgen_stats/ngs_passing.csv, ngs_rushing.csv, ngs_receiving.csv
 *          (week 0 of a regular season is the season total; the other rows are single weeks)
 * Output: src/assets/nflverse/ngs-stats.json
 * Usage: node scripts/fetch-nflverse-ngs.mjs
 */
import { fetchRows, loadSleeperIds, num, runWhenStarted, writeAsset } from "./lib/nflverse.mjs";
import { latestFinishedSeason } from "./lib/season.mjs";

export function buildNgsStats({ passing, rushing, receiving }, season, ids) {
  const byPlayer = new Map();
  const merge = (rows, pick) => {
    for (const row of rows) {
      const id = ids.byGsis.get(row.player_gsis_id);
      const isTotal = row.season_type === "REG" && Number(row.week) === 0;
      if (!id || !isTotal || Number(row.season) !== season) continue;
      byPlayer.set(id, { player_id: id, season, ...byPlayer.get(id), ...pick(row) });
    }
  };
  // Receiving first: a passer who also caught a ball keeps the air yards of the passes thrown.
  merge(receiving, (row) => ({
    avg_separation: num(row.avg_separation),
    avg_cushion: num(row.avg_cushion),
    avg_intended_air_yards: num(row.avg_intended_air_yards),
    catch_percentage: num(row.catch_percentage),
  }));
  merge(rushing, (row) => ({
    rush_yards_over_expected_per_att: num(row.rush_yards_over_expected_per_att),
  }));
  merge(passing, (row) => ({
    cpoe: num(row.completion_percentage_above_expectation),
    avg_intended_air_yards: num(row.avg_intended_air_yards),
    passer_rating: num(row.passer_rating),
  }));
  return [...byPlayer.values()];
}

runWhenStarted(import.meta.url, async () => {
  const [ids, passing, rushing, receiving] = await Promise.all([
    loadSleeperIds(),
    fetchRows("nextgen_stats/ngs_passing.csv"),
    fetchRows("nextgen_stats/ngs_rushing.csv"),
    fetchRows("nextgen_stats/ngs_receiving.csv"),
  ]);
  const files = { passing, rushing, receiving };
  await writeAsset("ngs-stats.json", buildNgsStats(files, latestFinishedSeason(), ids));
});
