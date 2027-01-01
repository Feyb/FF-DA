import assert from "node:assert/strict";
import { test } from "node:test";
import { isCurrentAdp, sleeperAdpCopy } from "./adp.mjs";

const now = new Date("2026-05-10T00:00:00Z");

test("last season's redraft ADP is current, a list from 2022 is not", () => {
  assert.equal(isCurrentAdp({ end_date: "2025-09-03" }, now), true);
  assert.equal(isCurrentAdp({ end_date: "2022-09-10" }, now), false);
});

test("a list without dates is kept", () => {
  assert.equal(isCurrentAdp(null, now), true);
});

test("REQ-SRC-06: the copy of Sleeper ADP keeps only real draft positions", () => {
  const copy = sleeperAdpCopy({
    9221: { adp_dynasty_2qb: 3.6, adp_ppr: 1.4, adp_std: 999, adp_rookie: 5, gp: 18, pts_ppr: 331 },
    1875: { adp_ppr: 999, gp: 18 },
    1: null,
  });
  assert.deepEqual(copy, { 9221: { adp_ppr: 1.4, adp_dynasty_2qb: 3.6 } });
});

test("an answer without players gives an empty copy", () => {
  assert.deepEqual(sleeperAdpCopy(null), {});
});
