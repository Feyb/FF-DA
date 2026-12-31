/**
 * Fetch Pro Football Reference advanced stats of the latest finished season.
 *
 * Sources: pfr_advstats/advstats_season_rec.csv and advstats_season_rush.csv (all seasons in one
 *          file, keyed by PFR ID). The files have no routes, so yards or targets per route run
 *          are not available.
 * Output: src/assets/nflverse/pfr-advstats.json
 * Usage: node scripts/fetch-nflverse-pfr-advstats.mjs
 */
import { fetchRows, loadSleeperIds, num, runWhenStarted, writeAsset } from "./lib/nflverse.mjs";
import { latestFinishedSeason } from "./lib/season.mjs";

export function buildPfrStats({ rec, rush }, season, ids) {
  const byPlayer = new Map();
  const merge = (rows, pick) => {
    for (const row of rows) {
      const id = ids.byPfr.get(row.pfr_id);
      if (!id || Number(row.season) !== season) continue;
      byPlayer.set(id, { player_id: id, season, ...byPlayer.get(id), ...pick(row) });
    }
  };
  merge(rec, (row) => ({ adot: num(row.adot), drop_pct: num(row.drop_percent) }));
  merge(rush, (row) => ({
    ybc_a: num(row.ybc_att),
    yac_a: num(row.yac_att),
    broken_tackles: num(row.brk_tkl),
  }));
  return [...byPlayer.values()];
}

runWhenStarted(import.meta.url, async () => {
  const [ids, rec, rush] = await Promise.all([
    loadSleeperIds(),
    fetchRows("pfr_advstats/advstats_season_rec.csv"),
    fetchRows("pfr_advstats/advstats_season_rush.csv"),
  ]);
  await writeAsset("pfr-advstats.json", buildPfrStats({ rec, rush }, latestFinishedSeason(), ids));
});
