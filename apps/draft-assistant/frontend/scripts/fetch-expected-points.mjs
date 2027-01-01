import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  ASSET_DIR,
  fetchRows,
  loadSleeperIds,
  num,
  runWhenStarted,
  writeAsset,
} from "./lib/nflverse.mjs";
import { nflSeason } from "./lib/season.mjs";

const RELEASES = "https://github.com/ffverse/ffopportunity/releases/download";
const FILE = "expected-points.json";

/** The source also has the playoffs and does not mark them. */
const LAST_REGULAR_WEEK = 18;

/** Sleeper's stat names, so that the league's scoring settings apply directly. */
const STATS = {
  rec: "receptions",
  rec_yd: "rec_yards_gained",
  rec_td: "rec_touchdown",
  rec_2pt: "rec_two_point_conv",
  rec_fd: "rec_first_down",
  rush_yd: "rush_yards_gained",
  rush_td: "rush_touchdown",
  rush_2pt: "rush_two_point_conv",
  rush_fd: "rush_first_down",
};

/** Zeros are left out to keep the file small. */
function statLine(row, suffix) {
  return Object.fromEntries(
    Object.entries(STATS)
      .map(([stat, column]) => [stat, num(row[column + suffix])])
      .filter(([, value]) => value),
  );
}

export function buildExpectedPoints(rows, ids) {
  const players = new Map();
  for (const row of rows) {
    const id = ids.byGsis.get(row.player_id);
    const week = num(row.week);
    if (!id || !week || week > LAST_REGULAR_WEEK) continue;
    const real = statLine(row, "");
    const fumblesLost = (num(row.rec_fumble_lost) ?? 0) + (num(row.rush_fumble_lost) ?? 0);
    if (fumblesLost) real.fum_lost = fumblesLost;
    if (!players.has(id)) players.set(id, { player_id: id, season: num(row.season), weeks: [] });
    players.get(id).weeks.push({ week, real, expected: statLine(row, "_exp") });
  }
  for (const { weeks } of players.values()) weeks.sort((a, b) => a.week - b.week);
  return [...players.values()];
}

async function storedSeason(dir) {
  try {
    return JSON.parse(await readFile(resolve(dir, FILE), "utf8")).players[0]?.season ?? 0;
  } catch {
    return 0;
  }
}

/** Before the first game of a season its file is missing or empty, and the last season counts. */
export async function syncExpectedPoints(season = nflSeason(), dir = ASSET_DIR) {
  const ids = await loadSleeperIds(dir);
  const load = async (year) =>
    buildExpectedPoints(await fetchRows(`latest-data/ep_weekly_${year}.csv`, RELEASES), ids);

  let players = await load(season).catch((error) => {
    if (error.status === 404) return [];
    throw error;
  });
  if (!players.length) {
    // The source deletes its file for a moment while it uploads a new one.
    if ((await storedSeason(dir)) >= season)
      throw new Error(`No expected points for ${season}; keeping the last good data`);
    players = await load(season - 1);
  }
  await writeAsset(FILE, players, dir);
}

runWhenStarted(import.meta.url, () => syncExpectedPoints());
