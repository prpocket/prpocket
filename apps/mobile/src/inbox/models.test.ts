import assert from "node:assert/strict";
import { test } from "node:test";
import { isOpinion, modelLabel, readModel, SECOND_OPINION, strongerTry, withModel } from "./models.ts";
import type { RunView } from "./types.ts";

const run = (more: Partial<RunView>): RunView => ({ id: "r", state: "staged", mode: "change", instruction: "Fix it", createdAt: "2026-12-22T10:00:00Z", ...more });

test("only a choice we know is remembered, and automatic is never sent", () => {
  assert.deepEqual([null, "", "opus", "stronger"].map(readModel), ["automatic", "automatic", "automatic", "stronger"]);
  assert.deepEqual([withModel("automatic"), withModel("faster")], [{}, { model: "faster" }]);
  assert.deepEqual([modelLabel(run({})), modelLabel(run({ model: "stronger" }))], [null, "Stronger"]);
});

test("a second opinion is told apart from other questions", () => {
  assert.equal(isOpinion(run({ instruction: SECOND_OPINION })), true);
  assert.equal(isOpinion(run({ instruction: "Why this file?" })), false);
});

test("a stronger try is offered where it can help", () => {
  assert.equal(strongerTry(run({}))?.mode, "change");
  assert.equal(strongerTry(run({ state: "failed", mode: "ask" }))?.mode, "ask");
  assert.equal(strongerTry(run({ state: "failed", model: "faster" }))?.mode, "change");
  for (const no of [{ model: "stronger" }, { state: "confirmed" }, { state: "answered", mode: "ask" }, { state: "failed", reason: "Save it again as CLAUDE_CODE_OAUTH_TOKEN." }] as Partial<RunView>[]) {
    assert.equal(strongerTry(run(no)), null);
  }
});
