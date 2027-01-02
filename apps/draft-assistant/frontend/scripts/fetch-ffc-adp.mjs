import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isCurrentAdp } from "./lib/adp.mjs";
import { fetchJson } from "./lib/fetch-json.mjs";
import { runWhenStarted } from "./lib/nflverse.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const OUTPUT_DIR = resolve(__dirname, "../src/assets/ffc");
const THIS_YEAR = new Date().getFullYear();
/** FFC rejects the new year until its first drafts, so last year's list is the next choice. */
const YEARS = process.env.FFC_YEAR ? [process.env.FFC_YEAR] : [THIS_YEAR, THIS_YEAR - 1];
const TEAMS = process.env.FFC_TEAMS ?? "12";

const BASE_URL = "https://fantasyfootballcalculator.com/api/v1/adp";

const FORMATS = [
  { key: "half-ppr", output: "adp-half-ppr-12team.json", path: "half-ppr" },
  { key: "ppr", output: "adp-ppr-12team.json", path: "ppr" },
  { key: "standard", output: "adp-standard-12team.json", path: "standard" },
  // FFC has no superflex list; its 2QB list values quarterbacks the same way.
  { key: "superflex", output: "adp-superflex-12team.json", path: "2qb" },
  { key: "dynasty", output: "adp-dynasty-12team.json", path: "dynasty" },
  { key: "rookie", output: "adp-rookie-12team.json", path: "rookie" },
];

function mapPlayers(rawPlayers) {
  if (!Array.isArray(rawPlayers)) return [];
  return rawPlayers
    .filter((p) => p?.name && typeof p.adp === "number")
    .map((p) => ({
      playerName: p.name,
      position: p.position ?? "",
      team: p.team ?? null,
      adp: p.adp,
      adpFormatted: p.adp_formatted ?? null,
      stdev: typeof p.stdev === "number" ? p.stdev : null,
      high: typeof p.high === "number" ? p.high : null,
      low: typeof p.low === "number" ? p.low : null,
      timesDrafted: typeof p.times_drafted === "number" ? p.times_drafted : null,
      bye: typeof p.bye === "number" ? p.bye : null,
    }));
}

async function fetchFormat(formatConfig) {
  const errors = [];
  for (const year of YEARS) {
    const url = `${BASE_URL}/${formatConfig.path}?teams=${encodeURIComponent(TEAMS)}&year=${encodeURIComponent(year)}`;
    try {
      const json = await fetchJson(url, {
        headers: { "user-agent": "ff-draft-assistant-ffc-sync/1.0" },
      });
      const players = mapPlayers(json?.players);
      if (!players.length) throw new Error(`empty list for ${year}`);
      return { players, meta: json?.meta ?? null, url };
    } catch (error) {
      errors.push(error.message);
    }
  }
  throw new Error(errors.join("; "));
}

async function writeJsonFile(path, data) {
  await writeFile(path, `${JSON.stringify(data)}\n`, "utf8");
}

export async function syncFfcAdp(dir = OUTPUT_DIR) {
  await mkdir(dir, { recursive: true });

  const metadata = {
    source: "fantasyfootballcalculator.com",
    generatedAt: new Date().toISOString(),
    teams: TEAMS,
    formats: {},
  };

  const errors = [];

  for (const formatConfig of FORMATS) {
    try {
      const { players: fetched, meta, url } = await fetchFormat(formatConfig);
      // An outdated list is written as empty, and the app uses the ranking order instead.
      const outdated = !isCurrentAdp(meta);
      const players = outdated ? [] : fetched;
      if (outdated) {
        console.warn(
          `[ffc-sync] "${formatConfig.key}" ADP is from ${meta?.end_date}; ignored as outdated`,
        );
      }
      const outputPath = resolve(dir, formatConfig.output);
      await writeJsonFile(outputPath, players);

      metadata.formats[formatConfig.key] = {
        output: formatConfig.output,
        count: players.length,
        outdated,
        url,
        meta,
      };

      console.log(`[ffc-sync] wrote ${players.length} players to ${outputPath}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[ffc-sync] failed format "${formatConfig.key}": ${message}`);
      errors.push({ key: formatConfig.key, error: message });

      // Keep the last good list; write an empty one only when there is none.
      const outputPath = resolve(dir, formatConfig.output);
      if (!existsSync(outputPath)) await writeJsonFile(outputPath, []);
    }
  }

  await writeJsonFile(resolve(dir, "metadata.json"), metadata);

  if (errors.length > 0) {
    throw new Error(
      `[ffc-sync] ${errors.length} format(s) failed: ${errors.map((e) => `${e.key}: ${e.error}`).join(", ")}`,
    );
  }
}

runWhenStarted(import.meta.url, syncFfcAdp);
