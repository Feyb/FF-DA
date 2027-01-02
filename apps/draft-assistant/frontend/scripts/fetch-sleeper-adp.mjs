import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sleeperAdpCopy } from "./lib/adp.mjs";
import { fetchJson } from "./lib/fetch-json.mjs";
import { runWhenStarted } from "./lib/nflverse.mjs";
import { nflSeason } from "./lib/season.mjs";

// This folder is already cached between deploys; the cache key depends on the list of folders.
const OUTPUT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../src/assets/sleeper-stats");
const PROJECTIONS = "https://api.sleeper.app/v1/projections/nfl/regular";

export async function syncSleeperAdp(dir = OUTPUT_DIR) {
  await mkdir(dir, { recursive: true });
  const errors = [];
  // Leagues for the next season are created from January on.
  for (const season of [nflSeason(), nflSeason() + 1]) {
    const path = resolve(dir, `adp-${season}.json`);
    try {
      const copy = sleeperAdpCopy(await fetchJson(`${PROJECTIONS}/${season}`));
      const count = Object.keys(copy).length;
      // An empty answer never replaces the last good list.
      if (count > 0 || !existsSync(path))
        await writeFile(path, `${JSON.stringify(copy)}\n`, "utf8");
      console.log(`[sleeper-adp] ${season}: ${count} players with ADP`);
    } catch (error) {
      errors.push(`${season}: ${error.message}`);
    }
  }
  if (errors.length) throw new Error(`[sleeper-adp] ${errors.join("; ")}`);
}

runWhenStarted(import.meta.url, syncSleeperAdp);
