import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { sleeperAdpCopy } from "./lib/adp.mjs";
import { nflSeason } from "./lib/season.mjs";

// This folder is already cached between deploys; the cache key depends on the list of folders.
const OUTPUT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../src/assets/sleeper-stats");
const RETRIES = 2;

async function fetchProjections(season) {
  const url = `https://api.sleeper.app/v1/projections/nfl/regular/${season}`;
  for (let attempt = 0; ; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      return await response.json();
    } catch (error) {
      if (attempt === RETRIES) throw error;
      await new Promise((done) => setTimeout(done, 500 * (attempt + 1)));
    }
  }
}

await mkdir(OUTPUT_DIR, { recursive: true });

// Leagues for the next season are created from January on.
for (const season of [nflSeason(), nflSeason() + 1]) {
  const path = resolve(OUTPUT_DIR, `adp-${season}.json`);
  try {
    const copy = sleeperAdpCopy(await fetchProjections(season));
    const count = Object.keys(copy).length;
    // An empty answer never replaces the last good list.
    if (count > 0 || !existsSync(path)) await writeFile(path, `${JSON.stringify(copy)}\n`, "utf8");
    console.log(`[sleeper-adp] ${season}: ${count} players with ADP`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[sleeper-adp] ${season} failed: ${message}`);
    process.exitCode = 1;
  }
}
