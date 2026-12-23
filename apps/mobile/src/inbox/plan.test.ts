import assert from "node:assert/strict";
import { test } from "node:test";
import { hasClaude, inShort, planOf } from "./plan.ts";
import type { PrSummary, RunView } from "./types.ts";

const run = (state: RunView["state"]): RunView => ({ id: "r", state, instruction: "", createdAt: "" });
const pr = (id: string, badges: PrSummary["badges"], more: Partial<PrSummary> = {}): PrSummary => ({ id, owner: "o", repo: "r", number: 1, title: id, url: "", badges, updatedAt: "2026-12-22T10:00:00Z", ...more });

test("the plan starts with a finished change, then goes by urgency, and leaves out what waits", () => {
  const items = [
    pr("quiet", ["approved"]),
    pr("ci", ["ci_failing"]),
    pr("reply", ["needs_reply"]),
    pr("staged", [], { activeRun: run("staged") }),
    pr("busy", ["ci_failing"], { activeRun: run("running") }),
  ];
  assert.deepEqual(planOf(items).map((p) => p.id), ["staged", "reply", "ci"]);
  assert.deepEqual(items.filter(hasClaude).map((p) => p.id), ["busy"]);
  assert.deepEqual(planOf([]), []);
});

test("says in short what one needs", () => {
  assert.equal(inShort(pr("a", ["ci_failing", "conflict"])), "Resolve the merge conflict");
  assert.equal(inShort(pr("a", ["ci_failing"])), "Fix the failing checks");
  assert.equal(inShort(pr("a", ["bot_review"])), "Go through the bot review");
  assert.equal(inShort(pr("a", ["conflict"], { activeRun: run("staged") })), "Read Claude's change");
});
