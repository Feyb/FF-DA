/** FantasyPros expert rankings from the weekly files of the DynastyProcess project. */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv } from "./lib/csv.mjs";
import { num, runWhenStarted } from "./lib/nflverse.mjs";
import { writeList } from "./lib/ranking-list.mjs";

const OUTPUT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../src/assets/fantasypros");
const FILES = "https://raw.githubusercontent.com/dynastyprocess/data/master/files";

const LISTS = [
  { page: "dynasty-overall", output: "players-1qb.json" },
  { page: "dynasty-op", output: "players-superflex.json" },
  { page: "dynasty-rk", output: "players-rookie.json" },
  { page: "redraft-overall", output: "players-redraft.json" },
];
const POSITIONS = new Set(["QB", "RB", "WR", "TE"]);

async function fetchRows(file) {
  const url = `${FILES}/${file}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  const rows = parseCsv(await response.text());
  if (!rows.length) throw new Error(`No rows in ${url}`);
  return rows;
}

// The file keeps the order of FantasyPros. Sorting by average rank would lift a player whom only
// a few experts ranked.
function buildList(rankings, page, sleeperIds) {
  return rankings
    .filter((row) => row.page_type === page && POSITIONS.has(row.pos))
    .map((row, index) => ({
      playerName: row.player,
      sleeperId: sleeperIds.get(row.id) ?? null,
      position: row.pos,
      team: row.team === "FA" ? null : row.team,
      rank: index + 1,
      averageRank: num(row.ecr) ?? null,
      best: num(row.best) ?? null,
      worst: num(row.worst) ?? null,
      spread: num(row.sd) ?? null,
      date: row.scrape_date,
    }));
}

export async function syncFantasyPros(dir = OUTPUT_DIR) {
  const [rankings, players] = await Promise.all([
    fetchRows("db_fpecr_latest.csv"),
    fetchRows("db_playerids.csv"),
  ]);
  const sleeperIds = new Map(
    players.filter((p) => p.sleeper_id !== "NA").map((p) => [p.fantasypros_id, p.sleeper_id]),
  );

  const errors = [];
  for (const { page, output } of LISTS) {
    try {
      const list = buildList(rankings, page, sleeperIds);
      await writeList(resolve(dir, output), list);
      console.log(`[fp-sync] wrote ${list.length} players to ${output}`);
    } catch (error) {
      errors.push(error.message);
    }
  }
  if (errors.length) throw new Error(`[fp-sync] ${errors.join("; ")}`);
}

runWhenStarted(import.meta.url, syncFantasyPros);
