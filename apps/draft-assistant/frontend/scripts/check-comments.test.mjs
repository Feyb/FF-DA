import assert from "node:assert/strict";
import { test } from "node:test";
import { linesWithRequirement } from "./check-comments.mjs";

test("finds a requirement number in every kind of comment", () => {
  const text = [
    "const a = 1; // see REQ-SRC-01",
    "/** REQ-SRC-02 */",
    " * REQ-SRC-03",
    "<!-- REQ-SRC-04 -->",
  ].join("\n");
  assert.deepEqual(linesWithRequirement(text), [1, 2, 3, 4]);
});

test("accepts a requirement number in a test name", () => {
  assert.deepEqual(linesWithRequirement('it("REQ-SRC-01: loads the list", () => {'), []);
});
