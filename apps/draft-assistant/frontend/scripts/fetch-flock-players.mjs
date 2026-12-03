/**
 * fetch-flock-players.mjs
 *
 * Fetches Flock Fantasy rankings. The rankings API is public (no login needed,
 * verified from GitHub-hosted runners on 2026-12-03).
 *
 * Env:
 *   FLOCK_YEAR            – rankings season (default: current NFL season, see lib/season.mjs)
 *   FLOCK_PROSPECT_YEAR   – rookie class for prospect rankings (default: next draft class)
 *
 * A format that fails keeps its previous file (written by an earlier run / CI cache).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { nflSeason, rookieClass } from "./lib/season.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const OUTPUT_DIR = resolve(__dirname, "../src/assets/flock");
const YEAR = process.env.FLOCK_YEAR ?? String(nflSeason());
const PROSPECT_YEAR = process.env.FLOCK_PROSPECT_YEAR ?? String(rookieClass());
const API = "https://api.flockfantasy.com/rankings";

const FORMATS = [
  {
    key: "1qb",
    output: "players-1qb.json",
    query: {
      format: "ONEQB",
      year: YEAR,
      deltaRankType: "overall",
      deltaFormat: "DYNASTY",
      deltaSubformat: "1QB",
    },
  },
  {
    key: "superflex",
    output: "players-superflex.json",
    query: {
      format: "SUPERFLEX",
      year: YEAR,
      deltaRankType: "overall",
      deltaFormat: "DYNASTY",
      deltaSubformat: "SUPERFLEX",
    },
  },
  {
    key: "rookies-1qb",
    output: "players-rookies-1qb.json",
    query: { format: "PROSPECTS", year: PROSPECT_YEAR },
  },
  {
    key: "rookies-sf",
    output: "players-rookies-sf.json",
    query: { format: "PROSPECTS_SF", year: PROSPECT_YEAR },
  },
];

const HEADERS = {
  accept: "application/json,text/plain,*/*",
  "user-agent": "ff-draft-assistant-flock-sync/1.0",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function buildUrl(query) {
  return `${API}?${new URLSearchParams({ pickType: "hybrid", ...query }).toString()}`;
}

async function fetchJson(url, retries = 2) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.json();
    } catch (error) {
      lastError = error;
      if (attempt < retries) await sleep(800 * (attempt + 1));
    }
  }
  throw lastError;
}

async function writeJsonFile(path, data) {
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

async function run() {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const metadata = {
    source: "flockfantasy.com",
    generatedAt: new Date().toISOString(),
    year: YEAR,
    prospectYear: PROSPECT_YEAR,
    formats: {},
  };
  const errors = [];

  for (const cfg of FORMATS) {
    const url = buildUrl(cfg.query);
    try {
      const data = await fetchJson(url);
      const count = Array.isArray(data?.data) ? data.data.length : 0;
      if (count === 0) throw new Error(`empty response for ${url}`);
      await writeJsonFile(resolve(OUTPUT_DIR, cfg.output), data);
      metadata.formats[cfg.key] = { output: cfg.output, count, url };
      console.log(`[flock-sync] ${cfg.key}: wrote ${count} players`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[flock-sync] ${cfg.key} failed: ${message} (previous file kept)`);
      errors.push({ key: cfg.key, error: message });
    }
  }

  if (Object.keys(metadata.formats).length > 0) {
    await writeJsonFile(resolve(OUTPUT_DIR, "metadata.json"), metadata);
  }
  if (errors.length > 0) process.exitCode = 1;
}

run().catch((error) => {
  console.error(`[flock-sync] failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
