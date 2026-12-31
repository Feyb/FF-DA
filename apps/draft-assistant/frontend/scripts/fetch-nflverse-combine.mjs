import { fetchRows, loadSleeperIds, num, runWhenStarted, writeAsset } from "./lib/nflverse.mjs";

export function buildCombine(rows, ids) {
  return rows
    .filter((row) => row.player_name)
    .map((row) => ({
      player_id: ids.byPfr.get(row.pfr_id) ?? null,
      player_name: row.player_name,
      position: row.pos || null,
      season: Number(row.season),
      forty: num(row.forty) ?? null,
      vertical: num(row.vertical) ?? null,
      broad_jump: num(row.broad_jump) ?? null,
      bench: num(row.bench) ?? null,
      cone: num(row.cone) ?? null,
      shuttle: num(row.shuttle) ?? null,
    }));
}

runWhenStarted(import.meta.url, async () => {
  const [ids, rows] = await Promise.all([loadSleeperIds(), fetchRows("combine/combine.csv")]);
  await writeAsset("combine.json", buildCombine(rows, ids));
});
