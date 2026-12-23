import assert from "node:assert/strict";
import { test } from "node:test";

import { issueIdeas, prIdeas } from "./ideas.ts";
import { buildInstruction, MAX_INSTRUCTION } from "./logic.ts";
import { groupComments } from "./review.ts";
import type { PrCheck, PrThread } from "./types.ts";

const thread = (n: number, body: string): PrThread => ({ id: String(n), author: "hubot", isBot: false, body, path: "a.ts", line: n, url: "https://github.com", at: "2026-12-20T00:00:00Z", conversation: String(n), resolved: false });
const broken: PrCheck[] = [{ name: "test", state: "failed", url: "https://github.com" }];
const labels = (ideas: { label: string }[]) => ideas.map((i) => i.label);

test("offers what this pull request needs first", () => {
  const talks = groupComments([thread(1, "Rename this")]);
  assert.deepEqual(labels(prIdeas({ role: "author", checks: broken }, talks, "change")).slice(0, 2), ["Fix the checks", "Do what reviewers asked"]);
  assert.deepEqual(labels(prIdeas({ role: "author", checks: [] }, [], "change")), ["Add tests", "Clean up"]);
  assert.equal(prIdeas({ role: "author", checks: broken }, talks, "change")[0].attach[0].id, "checks");
});

test("someone else's pull request can only be asked about", () => {
  assert.deepEqual(prIdeas({ role: "reviewer", checks: broken }, [], "change"), prIdeas({ role: "reviewer", checks: broken }, [], "ask"));
});

test("an idea never holds more than can be sent", () => {
  const talks = groupComments(Array.from({ length: 9 }, (_, i) => thread(i + 1, "x".repeat(1_500))));
  const all = prIdeas({ role: "author", checks: broken }, talks, "change")[1];
  assert.ok(all.attach.length > 1 && all.attach.length < 9);
  assert.ok(buildInstruction(all.words, all.attach).length <= MAX_INSTRUCTION);
});

test("only the project's team is offered an answer to draft", () => {
  assert.ok(labels(issueIdeas({ canTriage: true }, "ask")).includes("Draft an answer"));
  assert.ok(!labels(issueIdeas({ canTriage: false }, "ask")).includes("Draft an answer"));
});
