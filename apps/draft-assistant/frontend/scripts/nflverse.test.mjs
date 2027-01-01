/**
 * The nflverse scripts against a few real rows (fixtures/nflverse, cut from the files of
 * December 2026): Josh Allen, Ja'Marr Chase and Bijan Robinson.
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";
import { buildCombine } from "./fetch-nflverse-combine.mjs";
import { buildDraftPicks } from "./fetch-nflverse-draft-picks.mjs";
import { syncExpectedPoints } from "./fetch-expected-points.mjs";
import { buildOpportunity } from "./fetch-nflverse-ff-opportunity.mjs";
import { buildNgsStats } from "./fetch-nflverse-ngs.mjs";
import { buildPfrStats } from "./fetch-nflverse-pfr-advstats.mjs";
import { buildPlayerStats } from "./fetch-nflverse-player-stats.mjs";
import { buildRosters } from "./fetch-nflverse-rosters.mjs";
import { parseCsv } from "./lib/csv.mjs";
import { loadSleeperIds, sleeperIdLookup, writeAsset } from "./lib/nflverse.mjs";
import { latestFinishedSeason } from "./lib/season.mjs";

const ALLEN = "4984";
const CHASE = "7564";
const ROBINSON = "9509";

const sample = async (name) =>
  parseCsv(await readFile(new URL(`./fixtures/nflverse/${name}.csv`, import.meta.url), "utf8"));
const ids = sleeperIdLookup(buildRosters(await sample("roster")));
const find = (players, id) => players.find((p) => p.player_id === id);

test("quoted commas, quotes and line breaks stay inside their field", () => {
  assert.deepEqual(parseCsv('a,b,c\r\n"x,1","say ""hi""","two\nlines"\r\n1,,3\r\n'), [
    { a: "x,1", b: 'say "hi"', c: "two\nlines" },
    { a: "1", b: "", c: "3" },
  ]);
});

test("the latest finished season changes in February", () => {
  assert.equal(latestFinishedSeason(new Date("2026-12-31T00:00:00Z")), 2025);
  assert.equal(latestFinishedSeason(new Date("2027-01-05T00:00:00Z")), 2025);
  assert.equal(latestFinishedSeason(new Date("2027-02-01T00:00:00Z")), 2026);
});

test("rosters: newest season wins, missing IDs are filled from older ones", () => {
  const rows = [
    { sleeper_id: "1", gsis_id: "", pfr_id: "P", full_name: "A", team: "NEW", season: "2026" },
    { sleeper_id: "1", gsis_id: "G", pfr_id: "P", full_name: "A", team: "OLD", season: "2025" },
    { sleeper_id: "", gsis_id: "X", pfr_id: "", full_name: "B", team: "OLD", season: "2025" },
  ];
  const [player, ...others] = buildRosters(rows);
  assert.equal(others.length, 0);
  assert.equal(player.team, "NEW");
  assert.equal(player.gsis_id, "G");
});

test("player stats: season totals by Sleeper ID, snap share without playoffs", async () => {
  const players = buildPlayerStats(
    await sample("stats_player_reg"),
    await sample("snap_counts"),
    ids,
  );
  const chase = find(players, CHASE);
  assert.equal(chase.season, 2025);
  assert.equal(chase.games, 16);
  assert.equal(chase.targets, 185);
  assert.equal(chase.receiving_yards, 1412);
  assert.ok(Math.abs(chase.snap_pct - 0.915) < 1e-9);
  assert.ok(Math.abs(find(players, ALLEN).snap_pct - 0.935) < 1e-9);
  assert.equal(find(players, ROBINSON).rushing_attempts, 287);
  // 60.71 passing EPA over 460 passes and 40 sacks; 31.20 rushing EPA over 16 games.
  assert.equal(find(players, ALLEN).epa_per_dropback.toFixed(3), "0.121");
  assert.equal(find(players, ALLEN).rush_epa_per_game.toFixed(2), "1.95");
  assert.equal(chase.epa_per_dropback, undefined);
});

test("weighted opportunity: half the carries plus the targets", async () => {
  const players = buildOpportunity(await sample("stats_player_reg"), ids);
  assert.deepEqual(find(players, ROBINSON), {
    player_id: ROBINSON,
    season: 2025,
    weighted_opportunity: 246.5,
  });
});

test("PFR: only the finished season, receiving and rushing merged", async () => {
  const files = {
    rec: await sample("advstats_season_rec"),
    rush: await sample("advstats_season_rush"),
  };
  const players = buildPfrStats(files, 2025, ids);
  assert.deepEqual(find(players, ROBINSON), {
    player_id: ROBINSON,
    season: 2025,
    adot: 0.9,
    drop_pct: 0.039,
    ybc_a: 2.8,
    yac_a: 2.3,
    broken_tackles: 22,
  });
});

test("Next Gen Stats: season totals of the finished season, not a single week", async () => {
  const files = {
    passing: await sample("ngs_passing"),
    rushing: await sample("ngs_rushing"),
    receiving: await sample("ngs_receiving"),
  };
  const players = buildNgsStats(files, 2025, ids);
  assert.equal(find(players, ALLEN).cpoe.toFixed(2), "1.54");
  assert.equal(find(players, ALLEN).season, 2025);
  assert.equal(find(players, CHASE).avg_separation.toFixed(2), "3.13");
});

test("draft picks: round and overall pick by Sleeper ID", async () => {
  const players = buildDraftPicks(await sample("draft_picks"), ids);
  const pick = (id) => [find(players, id).season, find(players, id).round, find(players, id).pick];
  assert.deepEqual(pick(ALLEN), [2018, 1, 7]);
  assert.deepEqual(pick(CHASE), [2021, 1, 5]);
  assert.deepEqual(pick(ROBINSON), [2023, 1, 8]);
});

test("combine: missing tests are null, players without a Sleeper ID are kept", async () => {
  const chase = find(buildCombine(await sample("combine"), ids), CHASE);
  assert.equal(chase.position, "WR");
  assert.equal(chase.forty, 4.34);
  assert.equal(chase.bench, null);
  const [prospect] = buildCombine([{ player_name: "New", pos: "WR", season: "2026" }], ids);
  assert.equal(prospect.player_id, null);
});

test("an empty source fails and keeps the last good data", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nflverse-"));
  await writeFile(join(dir, "x.json"), "last good data");
  await assert.rejects(writeAsset("x.json", [], dir), /keeping the last good data/);
  assert.equal(await readFile(join(dir, "x.json"), "utf8"), "last good data");
});

test("rosters from before the Sleeper IDs stop the other scripts", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nflverse-"));
  const old = { players: [{ player_id: "00-0036900", full_name: "Ja'Marr Chase" }] };
  await writeFile(join(dir, "rosters.json"), JSON.stringify(old));
  await assert.rejects(loadSleeperIds(dir), /no Sleeper IDs/);
});

/** Answers by season. A number is an error status. `stored` must survive a failed download. */
async function expectedPointsSync(answers, stored = { players: [] }) {
  const dir = await mkdtemp(join(tmpdir(), "nflverse-"));
  const file = join(dir, "expected-points.json");
  const read = async () => JSON.parse(await readFile(file, "utf8"));
  const rosters = { players: buildRosters(await sample("roster")) };
  await writeFile(join(dir, "rosters.json"), JSON.stringify(rosters));
  await writeFile(file, JSON.stringify(stored));
  const fetched = mock.method(globalThis, "fetch", async (url) => {
    const answer = answers[/ep_weekly_(\d+)\.csv$/.exec(url)[1]];
    return typeof answer === "number" ? new Response("", { status: answer }) : new Response(answer);
  });
  try {
    await syncExpectedPoints(2026, dir);
  } catch (error) {
    assert.deepEqual(await read(), stored);
    throw error;
  } finally {
    fetched.mock.restore();
  }
  return (await read()).players;
}
const expectedPointsCsv = () =>
  readFile(new URL("./fixtures/nflverse/ep_weekly.csv", import.meta.url), "utf8");

test("REQ-BS-01: expected points: real and expected numbers by week and Sleeper ID", async () => {
  const players = await expectedPointsSync({ 2026: await expectedPointsCsv() });

  assert.deepEqual(players.map((p) => p.player_id).sort(), [ALLEN, CHASE, ROBINSON].sort());
  const robinson = find(players, ROBINSON);
  assert.equal(robinson.season, 2026);
  assert.deepEqual(robinson.weeks, [
    {
      week: 15,
      real: { rec: 3, rec_yd: 37, rush_yd: 68, rec_fd: 1, rush_fd: 5, fum_lost: 1 },
      expected: {
        rec: 1.81,
        rec_yd: 22.07,
        rec_td: 0.03,
        rec_fd: 0.49,
        rush_yd: 91.39,
        rush_td: 0.94,
        rush_fd: 6.42,
      },
    },
  ]);
  assert.deepEqual(
    find(players, CHASE).weeks.map((w) => w.week),
    [15, 16],
  );
});

test("REQ-BS-01: expected points: playoff weeks are left out", async () => {
  const csv = (await expectedPointsCsv()).replaceAll(/,16,2026_16/g, ",19,2026_19");
  const players = await expectedPointsSync({ 2026: csv });
  assert.deepEqual(
    find(players, CHASE).weeks.map((w) => w.week),
    [15],
  );
});

test("REQ-BS-01: expected points: before the first game the last season is used", async () => {
  const last = (await expectedPointsCsv()).replaceAll(/^2026,/gm, "2025,");
  const headerOnly = last.split("\n")[0];
  for (const noGames of [404, headerOnly]) {
    const players = await expectedPointsSync({ 2026: noGames, 2025: last });
    assert.equal(find(players, CHASE).season, 2025);
  }
});

test("REQ-BS-02: expected points: a failed download keeps the old file", async () => {
  const last = await expectedPointsCsv();
  await assert.rejects(expectedPointsSync({ 2026: 500, 2025: last }), /HTTP 500/);
  // The release replaces its file by deleting it first, so this season can be gone for a moment.
  const stored = { players: [{ player_id: CHASE, season: 2026, weeks: [] }] };
  await assert.rejects(
    expectedPointsSync({ 2026: 404, 2025: last }, stored),
    /keeping the last good data/,
  );
});
