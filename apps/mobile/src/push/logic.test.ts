import assert from "node:assert/strict";
import { test } from "node:test";
import { pathOf, shownChoices } from "./logic.ts";

test("only what both the app and the backend know can be turned off", () => {
  assert.deepEqual(shownChoices({ weather: true, checks: false, claude: true }), [
    { kind: "claude", label: "Claude finishes", on: true },
    { kind: "checks", label: "A check fails", on: false },
  ]);
});

const ID = "11111111-1111-4111-8111-111111111111";

test("a tap opens the run, or else the pull request, and nothing else", () => {
  assert.equal(pathOf({ kind: "run", prId: ID, runId: ID }), `/run/${ID}`);
  assert.equal(pathOf({ kind: "conflict", prId: ID }), `/pr/${ID}`);
  assert.equal(pathOf({ kind: "team", prId: ID, teamId: ID }), `/team/${ID}`);
  assert.equal(pathOf({ kind: "several" }), "/inbox");
  for (const data of [null, "x", {}, { prId: "../settings" }, { runId: 3 }, { teamId: "../settings" }]) assert.equal(pathOf(data), null);
});
