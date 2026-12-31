/**
 * Fetch the season totals of the latest finished regular season.
 *
 * Sources: stats_player/stats_player_reg_{season}.csv  (totals and usage shares)
 *          snap_counts/snap_counts_{season}.csv        (share of offensive snaps, per game)
 *          The old `player_stats` release is frozen since 2025 and must not be used.
 * Output: src/assets/nflverse/player-stats.json
 * Usage: node scripts/fetch-nflverse-player-stats.mjs
 */
import { fetchRows, loadSleeperIds, num, runWhenStarted, writeAsset } from "./lib/nflverse.mjs";
import { latestFinishedSeason } from "./lib/season.mjs";

/** Average share of the offensive snaps over the regular-season games with at least one snap. */
export function snapShareByPlayer(rows, ids) {
  const shares = new Map();
  for (const row of rows) {
    const id = ids.byPfr.get(row.pfr_player_id);
    if (!id || row.game_type !== "REG" || !num(row.offense_snaps)) continue;
    if (!shares.has(id)) shares.set(id, []);
    shares.get(id).push(num(row.offense_pct) ?? 0);
  }
  return new Map(
    [...shares].map(([id, list]) => [id, list.reduce((sum, s) => sum + s, 0) / list.length]),
  );
}

const MIN_DROPBACKS = 100;

/** Expected points added of a passer; a handful of passes would distort the comparison. */
function passerEpa(row) {
  const dropbacks = (num(row.attempts) ?? 0) + (num(row.sacks_suffered) ?? 0);
  if (dropbacks < MIN_DROPBACKS) return {};
  return {
    epa_per_dropback: (num(row.passing_epa) ?? 0) / dropbacks,
    rush_epa_per_game: (num(row.rushing_epa) ?? 0) / (num(row.games) || 1),
  };
}

export function buildPlayerStats(statRows, snapRows, ids) {
  const snapShare = snapShareByPlayer(snapRows, ids);
  const players = [];
  for (const row of statRows) {
    const id = ids.byGsis.get(row.player_id);
    if (!id || row.season_type !== "REG") continue;
    players.push({
      player_id: id,
      player_name: row.player_display_name,
      season: Number(row.season),
      games: num(row.games) ?? 0,
      targets: num(row.targets) ?? 0,
      receptions: num(row.receptions) ?? 0,
      target_share: num(row.target_share),
      air_yards_share: num(row.air_yards_share),
      wopr: num(row.wopr),
      snap_pct: snapShare.get(id),
      racr: num(row.racr),
      receiving_yards: num(row.receiving_yards) ?? 0,
      receiving_tds: num(row.receiving_tds) ?? 0,
      rushing_yards: num(row.rushing_yards) ?? 0,
      rushing_attempts: num(row.carries) ?? 0,
      rushing_tds: num(row.rushing_tds) ?? 0,
      passing_yards: num(row.passing_yards) ?? 0,
      passing_tds: num(row.passing_tds) ?? 0,
      ...passerEpa(row),
    });
  }
  return players;
}

runWhenStarted(import.meta.url, async () => {
  const season = latestFinishedSeason();
  const [ids, stats, snaps] = await Promise.all([
    loadSleeperIds(),
    fetchRows(`stats_player/stats_player_reg_${season}.csv`),
    fetchRows(`snap_counts/snap_counts_${season}.csv`),
  ]);
  await writeAsset("player-stats.json", buildPlayerStats(stats, snaps, ids));
});
