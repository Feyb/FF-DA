import assert from "node:assert/strict";
import { test } from "node:test";
import { isCurrentAdp } from "./adp.mjs";

const now = new Date("2026-05-10T00:00:00Z");

test("last season's redraft ADP is current, a list from 2022 is not", () => {
  assert.equal(isCurrentAdp({ end_date: "2025-09-03" }, now), true);
  assert.equal(isCurrentAdp({ end_date: "2022-09-10" }, now), false);
});

test("a list without dates is kept", () => {
  assert.equal(isCurrentAdp(null, now), true);
});
