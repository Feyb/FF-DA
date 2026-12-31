/**
 * Shared parts of the nflverse sync scripts.
 *
 * Every player asset is keyed by the Sleeper player ID (`player_id`), because the app only knows
 * Sleeper IDs. The nflverse files use GSIS or Pro Football Reference IDs; rosters.json (written by
 * fetch-nflverse-rosters.mjs, which runs first) translates them.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseCsv } from "./csv.mjs";

export const RELEASES = "https://github.com/nflverse/nflverse-data/releases/download";

const ASSET_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../src/assets/nflverse");

/** Fetch and parse one file. Any failure throws, so the caller keeps its last good data. */
export async function fetchRows(path) {
  const url = `${RELEASES}/${path}`;
  console.log(`Fetching ${url}…`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return parseCsv(await res.text());
}

/** Number, or undefined when the source has no value (the asset then leaves the field out). */
export function num(value) {
  if (value === undefined || value === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** Lookups from the source IDs to Sleeper IDs. The first player listed for an ID wins. */
export function sleeperIdLookup(rosterPlayers) {
  const byGsis = new Map();
  const byPfr = new Map();
  for (const p of rosterPlayers) {
    if (!p.player_id) continue;
    if (p.gsis_id && !byGsis.has(p.gsis_id)) byGsis.set(p.gsis_id, p.player_id);
    if (p.pfr_id && !byPfr.has(p.pfr_id)) byPfr.set(p.pfr_id, p.player_id);
  }
  return { byGsis, byPfr };
}

export async function loadSleeperIds(dir = ASSET_DIR) {
  const { players } = JSON.parse(await readFile(resolve(dir, "rosters.json"), "utf8"));
  const ids = sleeperIdLookup(players);
  if (!ids.byGsis.size) throw new Error("rosters.json has no Sleeper IDs; keeping the last data");
  return ids;
}

/** Write an asset. An empty result throws and leaves the previous file untouched. */
export async function writeAsset(file, players, dir = ASSET_DIR) {
  if (!players.length) throw new Error(`No players for ${file}; keeping the last good data`);
  await mkdir(dir, { recursive: true });
  const output = { generatedAt: new Date().toISOString(), players };
  await writeFile(resolve(dir, file), JSON.stringify(output, null, 2), "utf8");
  console.log(`Wrote ${players.length} players → ${file}`);
}

/** Run `main` only when the script is started directly, not when a test imports it. */
export function runWhenStarted(moduleUrl, main) {
  if (!process.argv[1] || moduleUrl !== pathToFileURL(process.argv[1]).href) return;
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
