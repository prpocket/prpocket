import assert from "node:assert/strict";
import { test } from "node:test";
import { pathOf } from "./logic.ts";

const ID = "11111111-1111-4111-8111-111111111111";

test("a tap opens the run, or else the pull request, and nothing else", () => {
  assert.equal(pathOf({ kind: "run", prId: ID, runId: ID }), `/run/${ID}`);
  assert.equal(pathOf({ kind: "conflict", prId: ID }), `/pr/${ID}`);
  for (const data of [null, "x", {}, { prId: "../settings" }, { runId: 3 }]) assert.equal(pathOf(data), null);
});
