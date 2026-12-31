/**
 * The old `player_stats/player_stats.csv` is frozen by nflverse (last update May 2025) and must
 * not be used: it caused stale 2024 ranks and a 2024 schedule.
 */

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv } from "./lib/csv.mjs";
import { easternToIso } from "./lib/eastern-time.mjs";
import { nflSeason } from "./lib/season.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_DIR = resolve(__dirname, "../src/assets/nflverse");
const OUTPUT_FILE = resolve(OUTPUT_DIR, "defense-stats.json");

const BASE = "https://github.com/nflverse/nflverse-data/releases/download";
const statsUrl = (season) => `${BASE}/stats_player/stats_player_week_${season}.csv`;
const GAMES_URL = `${BASE}/schedules/games.csv`;

const POSITIONS = ["QB", "RB", "WR", "TE"];

const TEAM_ALIASES = { LA: "LAR", STL: "LAR", SD: "LAC", OAK: "LV" };
const normTeam = (t) => TEAM_ALIASES[t] ?? t;

/** A 404 is normal: the season file may not be published yet. */
async function fetchCsv(url) {
  console.log(`Fetching ${url}…`);
  const res = await fetch(url);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return parseCsv(await res.text());
}

function buildDefenseStats(rows) {
  const weekTotals = new Map();
  for (const row of rows ?? []) {
    if (row.season_type !== "REG") continue;
    if (!POSITIONS.includes(row.position)) continue;
    if (!row.opponent_team || !row.week) continue;
    const pts = Number(row.fantasy_points_ppr) || 0;
    const key = `${normTeam(row.opponent_team)}|${row.position}|${row.week}`;
    weekTotals.set(key, (weekTotals.get(key) ?? 0) + pts);
  }

  const defStats = new Map();
  for (const [key, total] of weekTotals) {
    const [team, pos] = key.split("|");
    const groupKey = `${team}|${pos}`;
    const existing = defStats.get(groupKey);
    if (existing) {
      existing.totalPts += total;
      existing.gameCount++;
    } else {
      defStats.set(groupKey, { totalPts: total, gameCount: 1 });
    }
  }
  return defStats;
}

function computeRanks(defStats) {
  const rankMap = new Map();
  for (const position of POSITIONS) {
    const entries = [];
    for (const [key, stat] of defStats) {
      const [team, pos] = key.split("|");
      if (pos !== position) continue;
      entries.push({ team, avgPts: stat.totalPts / stat.gameCount });
    }
    entries.sort((a, b) => b.avgPts - a.avgPts);
    entries.forEach((e, i) => rankMap.set(`${e.team}|${position}`, i + 1));
  }
  return rankMap;
}

function buildSchedule(games, season) {
  const byTeam = {};
  const kickoffs = {};
  let maxPlayedWeek = 0;
  let lastWeek = 0;

  for (const g of games) {
    if (Number(g.season) !== season || g.game_type !== "REG") continue;
    const week = Number(g.week);
    const home = normTeam(g.home_team);
    const away = normTeam(g.away_team);
    (byTeam[home] ??= {})[g.week] = away;
    (byTeam[away] ??= {})[g.week] = home;
    const kickoff = easternToIso(g.gameday, g.gametime);
    if (kickoff) {
      (kickoffs[home] ??= {})[g.week] = kickoff;
      (kickoffs[away] ??= {})[g.week] = kickoff;
    }
    if (week > lastWeek) lastWeek = week;
    if (g.home_score !== "" && week > maxPlayedWeek) maxPlayedWeek = week;
  }

  // The schedule is complete, so any gap is a real bye (past or future).
  const byeWeeks = {};
  for (const team of Object.keys(byTeam)) {
    byeWeeks[team] = [];
    for (let w = 1; w <= lastWeek; w++) {
      if (!byTeam[team][String(w)]) byeWeeks[team].push(String(w));
    }
  }

  return { byTeam, kickoffs, byeWeeks, maxPlayedWeek };
}

const avg = (s) => (s ? Math.round((s.totalPts / s.gameCount) * 10) / 10 : null);

async function main() {
  const SEASON = Number(process.env.NFL_SEASON) || nflSeason();
  const PREV = SEASON - 1;

  const [curRows, prevRows, games] = await Promise.all([
    fetchCsv(statsUrl(SEASON)),
    fetchCsv(statsUrl(PREV)),
    fetchCsv(GAMES_URL),
  ]);
  if (!games) throw new Error("games.csv not found");
  if (!curRows && !prevRows) throw new Error(`No stats for ${SEASON} or ${PREV}`);

  const curStats = buildDefenseStats(curRows);
  const prevStats = buildDefenseStats(prevRows);
  const curRanks = computeRanks(curStats);
  const prevRanks = computeRanks(prevStats);
  const { byTeam: schedule, kickoffs, byeWeeks, maxPlayedWeek } = buildSchedule(games, SEASON);

  const allTeams = new Set(Object.keys(schedule));
  for (const key of [...curStats.keys(), ...prevStats.keys()]) allTeams.add(key.split("|")[0]);

  const teams = {};
  for (const team of allTeams) {
    teams[team] = {};
    for (const position of POSITIONS) {
      const k = `${team}|${position}`;
      teams[team][position] = {
        curAvgPts: avg(curStats.get(k)),
        curGames: curStats.get(k)?.gameCount ?? 0,
        curRank: curRanks.get(k) ?? null,
        prevAvgPts: avg(prevStats.get(k)),
        prevRank: prevRanks.get(k) ?? null,
      };
    }
  }

  const output = {
    generatedAt: new Date().toISOString(),
    currentSeason: SEASON,
    teams,
    schedule,
    kickoffs,
    byeWeeks,
    maxPlayedWeek,
  };

  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(OUTPUT_FILE, JSON.stringify(output, null, 2), "utf8");
  console.log(
    `Wrote defense stats for ${allTeams.size} teams, schedule for ${Object.keys(schedule).length} teams ` +
      `(season ${SEASON}, maxPlayedWeek=${maxPlayedWeek}) → ${OUTPUT_FILE}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
