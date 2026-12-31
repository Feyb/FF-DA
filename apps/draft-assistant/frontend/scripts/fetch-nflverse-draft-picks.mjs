/**
 * Fetch the NFL draft round and overall pick per player.
 *
 * Source: draft_picks/draft_picks.csv
 * Output: src/assets/nflverse/draft-picks.json
 * Usage: node scripts/fetch-nflverse-draft-picks.mjs
 */
import { fetchRows, loadSleeperIds, num, runWhenStarted, writeAsset } from "./lib/nflverse.mjs";

export function buildDraftPicks(rows, ids) {
  const byPlayer = new Map();
  for (const row of rows) {
    const id = ids.byGsis.get(row.gsis_id) ?? ids.byPfr.get(row.pfr_player_id);
    if (!id) continue;
    byPlayer.set(id, {
      player_id: id,
      season: Number(row.season),
      round: num(row.round) ?? null,
      pick: num(row.pick) ?? null,
      position: row.position || null,
    });
  }
  return [...byPlayer.values()];
}

runWhenStarted(import.meta.url, async () => {
  const [ids, rows] = await Promise.all([
    loadSleeperIds(),
    fetchRows("draft_picks/draft_picks.csv"),
  ]);
  await writeAsset("draft-picks.json", buildDraftPicks(rows, ids));
});
