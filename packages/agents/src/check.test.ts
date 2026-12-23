import { test } from "node:test";
import assert from "node:assert/strict";
import { readCheck } from "./check.ts";

const sha = "a".repeat(40);

test("the result of the project's check is read, with its last lines when it didn't pass", () => {
  assert.deepEqual(readCheck(`passed ${sha}\n42 tests`, sha), { state: "passed" });
  assert.deepEqual(readCheck(`failed ${sha}\n1 test failed\n  at a.ts:3\n`, sha), { state: "failed", output: "1 test failed\n  at a.ts:3" });
  assert.deepEqual(readCheck(`failed-before ${sha}`, sha), { state: "failed", older: true });
  assert.deepEqual(readCheck(`too-long ${sha}\n`, sha), { state: "not-run", reason: "too-long" });
});

test("anything else says nothing about this commit", () => {
  const unknown = { state: "not-run", reason: "unknown" };
  for (const note of [null, "", "passed", `passed ${"b".repeat(40)}`, `constructor ${sha}`, `All good\npassed ${sha}`]) assert.deepEqual(readCheck(note, sha), unknown);
});
