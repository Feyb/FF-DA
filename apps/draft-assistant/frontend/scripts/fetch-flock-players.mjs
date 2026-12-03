/**
 * fetch-flock-players.mjs
 *
 * Fetches Flock Fantasy rankings. The rankings API is public (no login needed,
 * verified from GitHub-hosted runners on 2026-12-03).
 *
 * Env:
 *   FLOCK_YEAR            – rankings season (default: current NFL season, see lib/season.mjs)
 *   FLOCK_PROSPECT_YEAR   – rookie class for prospect rankings (default: next draft class,
 *                           falling back to the previous class until Flock publishes it)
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
const PROSPECT_YEARS = process.env.FLOCK_PROSPECT_YEAR
  ? [process.env.FLOCK_PROSPECT_YEAR]
  : [String(rookieClass()), String(rookieClass() - 1)];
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
    query: { format: "PROSPECTS" },
    years: PROSPECT_YEARS,
  },
  {
    key: "rookies-sf",
    output: "players-rookies-sf.json",
    query: { format: "PROSPECTS_SF" },
    years: PROSPECT_YEARS,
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
    formats: {},
  };
  const errors = [];

  for (const cfg of FORMATS) {
    // Prospect formats try each candidate class in order (newest first).
    const candidates = cfg.years ? cfg.years.map((year) => ({ ...cfg.query, year })) : [cfg.query];
    let lastError = null;
    let onlyEmpty = true;
    let written = false;
    for (const query of candidates) {
      const url = buildUrl(query);
      try {
        const data = await fetchJson(url);
        const count = Array.isArray(data?.data) ? data.data.length : 0;
        if (count === 0)
          throw Object.assign(new Error(`empty response for ${url}`), { empty: true });
        await writeJsonFile(resolve(OUTPUT_DIR, cfg.output), data);
        metadata.formats[cfg.key] = { output: cfg.output, count, year: query.year, url };
        console.log(`[flock-sync] ${cfg.key}: wrote ${count} players (year ${query.year})`);
        written = true;
        break;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
        if (!error?.empty) onlyEmpty = false;
        if (candidates.length > 1)
          console.log(`[flock-sync] ${cfg.key}: ${lastError}, trying next class`);
      }
    }
    if (!written && cfg.years && onlyEmpty) {
      // No class published right now (between NFL draft and next class release): expected.
      console.log(`[flock-sync] ${cfg.key}: no prospect class published yet, previous file kept`);
    } else if (!written) {
      console.error(`[flock-sync] ${cfg.key} failed: ${lastError} (previous file kept)`);
      errors.push({ key: cfg.key, error: lastError });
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
