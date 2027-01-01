/**
 * The ranking scripts against a few real rows: FantasyPros from the DynastyProcess files of
 * 25 December 2026 (fixtures/dynastyprocess), FantasyCalc from 1 January 2027.
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { syncFantasyCalc } from "./fetch-fantasycalc.mjs";
import { syncFantasyPros } from "./fetch-fantasypros.mjs";

const sample = (name) =>
  readFile(new URL(`./fixtures/dynastyprocess/${name}`, import.meta.url), "utf8");
const RANKINGS = await sample("db_fpecr_latest.csv");
const PLAYER_IDS = await sample("db_playerids.csv");

const emptyDir = () => mkdtemp(join(tmpdir(), "rankings-"));
const read = async (dir, file) => JSON.parse(await readFile(join(dir, file), "utf8"));

/** `answers` maps a part of the address to a body; an address without one gives HTTP 404. */
function answerWith(t, answers) {
  t.mock.method(globalThis, "fetch", async (url) => {
    const body = Object.entries(answers).find(([part]) => String(url).includes(part))?.[1];
    return body === undefined ? new Response("", { status: 404 }) : new Response(body);
  });
}

const withoutPage = (page) =>
  RANKINGS.split("\n")
    .filter((line) => !line.includes(`,${page},`))
    .join("\n");

test("REQ-SRC-05: FantasyPros lists have only QB, RB, WR and TE, numbered without gaps", async (t) => {
  const dir = await emptyDir();
  answerWith(t, { db_fpecr_latest: RANKINGS, db_playerids: PLAYER_IDS });
  await syncFantasyPros(dir);

  const order = async (file) => (await read(dir, file)).map((p) => [p.rank, p.playerName]);
  assert.deepEqual(await order("players-1qb.json"), [
    [1, "Ja'Marr Chase"],
    [2, "Josh Allen"],
    [3, "Jeremiyah Love"],
    [4, "Carnell Tate"],
    [5, "Hunter Henry"],
    [6, "Geno Smith"],
    [7, "Matt Hibner"],
    [8, "CJ Daniels"],
  ]);
  // Smith's average of 158.25 is better than Henry's 197.5, but fewer experts ranked him.
  assert.deepEqual((await order("players-superflex.json")).slice(0, 6), [
    [1, "Josh Allen"],
    [2, "Ja'Marr Chase"],
    [3, "Jeremiyah Love"],
    [4, "Carnell Tate"],
    [5, "Hunter Henry"],
    [6, "Geno Smith"],
  ]);
  assert.deepEqual(await order("players-rookie.json"), [
    [1, "Jeremiyah Love"],
    [2, "Carnell Tate"],
    [3, "CJ Daniels"],
    [4, "Matt Hibner"],
  ]);
  assert.deepEqual((await order("players-redraft.json")).slice(4), [
    [5, "Hunter Henry"],
    [6, "Geno Smith"],
    [7, "CJ Daniels"],
    [8, "Matt Hibner"],
  ]);
});

test("REQ-SRC-05: a FantasyPros row has the Sleeper ID, the expert ranks and the date", async (t) => {
  const dir = await emptyDir();
  answerWith(t, { db_fpecr_latest: RANKINGS, db_playerids: PLAYER_IDS });
  await syncFantasyPros(dir);

  const rookies = await read(dir, "players-rookie.json");
  assert.deepEqual(rookies[1], {
    playerName: "Carnell Tate",
    sleeperId: "13279",
    position: "WR",
    team: "TEN",
    rank: 2,
    averageRank: 2.6,
    best: 2,
    worst: 5,
    spread: 0.96,
    date: "2026-12-25",
  });
  // Daniels has no Sleeper ID in the table, Hibner is not in it at all.
  assert.deepEqual(
    rookies.slice(2).map((p) => p.sleeperId),
    [null, null],
  );
});

test("REQ-SRC-03: a FantasyPros list that is missing from the download keeps the last one", async (t) => {
  const dir = await emptyDir();
  await writeFile(join(dir, "players-rookie.json"), '["last good"]');
  answerWith(t, { db_fpecr_latest: withoutPage("dynasty-rk"), db_playerids: PLAYER_IDS });

  await assert.rejects(syncFantasyPros(dir), /players-rookie\.json/);
  assert.deepEqual(await read(dir, "players-rookie.json"), ["last good"]);
  assert.equal((await read(dir, "players-1qb.json")).length, 8);
});

test("REQ-SRC-03: a failed or empty FantasyPros download keeps every last list", async (t) => {
  const dir = await emptyDir();
  const files = ["players-1qb.json", "players-superflex.json", "players-rookie.json"];
  for (const file of files) await writeFile(join(dir, file), '["last good"]');

  for (const answers of [
    { db_playerids: PLAYER_IDS },
    { db_fpecr_latest: RANKINGS },
    { db_fpecr_latest: "", db_playerids: PLAYER_IDS },
    { db_fpecr_latest: RANKINGS, db_playerids: "" },
  ]) {
    answerWith(t, answers);
    await assert.rejects(syncFantasyPros(dir));
    for (const file of files) assert.deepEqual(await read(dir, file), ["last good"]);
  }
});

const GIBBS = {
  player: { name: "Jahmyr Gibbs", sleeperId: "9221", position: "RB" },
  value: 12090,
  overallRank: 1,
  positionRank: 1,
  trend30Day: 166,
  redraftValue: 10514,
  combinedValue: 22604,
  maybeMovingStandardDeviation: 2,
};

test("REQ-SRC-03: a failed or empty FantasyCalc download keeps the last list", async (t) => {
  const dir = await emptyDir();
  const failed = "values-1qb-dynasty.json";
  const empty = "values-superflex-dynasty.json";
  for (const file of [failed, empty]) await writeFile(join(dir, file), '["last good"]');
  answerWith(t, {
    "isDynasty=true&numQbs=2": "[]",
    "isDynasty=false": JSON.stringify([GIBBS]),
  });

  await assert.rejects(syncFantasyCalc(dir), /1qb-dynasty.*superflex-dynasty/);

  assert.deepEqual(await read(dir, failed), ["last good"]);
  assert.deepEqual(await read(dir, empty), ["last good"]);
  const [gibbs] = await read(dir, "values-1qb-redraft.json");
  assert.equal(gibbs.sleeperId, "9221");
  assert.equal(gibbs.value, 12090);
});
