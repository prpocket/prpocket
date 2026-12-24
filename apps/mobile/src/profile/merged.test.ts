import assert from "node:assert/strict";
import { test } from "node:test";
import { type MergedPull, readMerged, weekText } from "./merged.ts";

const NOW = Date.parse("2026-12-24T10:00:00Z");
const pull = (number: number, daysAgo: number, repo = "notes-app"): MergedPull => ({
  owner: "hubot", repo, number, title: `Fix ${number}`, url: `https://github.com/hubot/${repo}/pull/${number}`, mergedAt: new Date(NOW - daysAgo * 24 * 3_600_000).toISOString(),
});

test("a week lists what was merged in it by project, with links", () => {
  const pulls = [pull(9, 1), pull(4, 2, "ui-kit"), pull(7, 6.9), pull(3, 7.1)];
  assert.equal(weekText({ pulls, total: 4 }, NOW), `My last 7 days on GitHub: 3 pull requests merged.

hubot/notes-app
#9 Fix 9
https://github.com/hubot/notes-app/pull/9
#7 Fix 7
https://github.com/hubot/notes-app/pull/7

hubot/ui-kit
#4 Fix 4
https://github.com/hubot/ui-kit/pull/4`);
  assert.match(weekText({ pulls: [pull(9, 1)], total: 1 }, NOW)!, /: 1 pull request merged\./);
});

test("a week without a merge has nothing to share", () => {
  assert.equal(weekText({ pulls: [], total: 0 }, NOW), null);
  assert.equal(weekText({ pulls: [pull(3, 8)], total: 1 }, NOW), null);
});

test("a very busy week stays short and doesn't claim to know them all", () => {
  const text = weekText({ pulls: Array.from({ length: 25 }, (_, i) => pull(i + 1, 1)), total: 140 }, NOW)!;
  assert.match(text, /^My last 7 days on GitHub: at least 25 pull requests merged\./);
  assert.equal(text.match(/https:/g)?.length, 20);
  assert.match(text, /And 5 more\.$/);
});

test("an older backend, which answers with the account, has no list", () => {
  assert.equal(readMerged({ login: "octocat", installations: [] }), null);
  assert.equal(readMerged(null), null);
  assert.deepEqual(readMerged({ pulls: [], total: 0, surprise: 1 }), { pulls: [], total: 0 });
});
