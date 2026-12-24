import { test } from "node:test";
import assert from "node:assert/strict";
import { addIssues, addPage, groupIssues, groupPulls, parseItem, parseProject, searchBoard, sizeOf, usefulFilters, waitingLongest, withoutGone } from "./board.ts";
import { itemKey } from "./known.ts";
import type { Board, BoardPull } from "./types.ts";

const pull = (number: number, more: Partial<BoardPull> = {}): BoardPull => ({
  number, title: "T", url: "u", author: "ann", isBot: false, firstTime: false, stage: "review", why: "No review yet", since: `2026-12-${10 + number}T00:00:00Z`,
  updatedAt: "2026-12-20T00:00:00Z", additions: 100, deletions: 0, files: 1, comments: 0, labels: [], ...more,
});

test("what maintainers can act on comes first, longest waiting on top", () => {
  const groups = groupPulls([pull(1, { stage: "draft" }), pull(3), pull(2), pull(4, { stage: "author" }), pull(5, { stage: "author" }), pull(6, { stage: "merge" })]);
  assert.deepEqual(groups.map((g) => [g.stage, g.data.map((p) => p.number)]), [["merge", [6]], ["review", [2, 3]], ["author", [5, 4]], ["draft", [1]]]);
});

test("only filters that make a difference are offered, and they apply", () => {
  const pulls = [pull(1, { additions: 5 }), pull(2, { isBot: true })];
  assert.deepEqual(usefulFilters(pulls), ["quick", "people"]);
  assert.deepEqual(groupPulls(pulls, "quick")[0].data.map((p) => p.number), [1]);
  assert.deepEqual(usefulFilters([pull(1), pull(2)]), []);
});

test("a next page is added without doubles", () => {
  const board = { owner: "o", repo: "r", url: "u", totalPulls: 3, totalIssues: 0, issues: [], pulls: [pull(1), pull(2)], next: "c1" } satisfies Board;
  const both = addPage(board, { ...board, pulls: [pull(2, { title: "new" }), pull(3)], next: undefined });
  assert.deepEqual(both.pulls.map((p) => [p.number, p.title]), [[1, "T"], [2, "new"], [3, "T"]]);
  assert.equal(both.next, undefined);
});

test("a project is read from a name or an address", () => {
  const react = { owner: "facebook", repo: "react" };
  for (const text of [" facebook/react ", "https://github.com/facebook/react", "github.com/facebook/react/pulls?q=1", "https://github.com/facebook/react.git"]) assert.deepEqual(parseProject(text), react);
  assert.deepEqual(parseProject("a/b.js"), { owner: "a", repo: "b.js" });
  assert.deepEqual(parseItem(" https://github.com/facebook/react/pull/12/files#diff-1 "), { ...react, kind: "pull", number: 12 });
  assert.deepEqual(parseItem("github.com/facebook/react/issues/7?x=1"), { ...react, kind: "issue", number: 7 });
  for (const text of ["facebook/react", "https://github.com/facebook/react/pulls", "https://github.com/facebook/react/pull/x", "https://gitlab.com/a/b/pull/1"]) assert.equal(parseItem(text), null, text);
  for (const text of ["react", "", "a/..", "a b/c", "https://gitlab.com/a/b", "-a/b"]) assert.equal(parseProject(text), null, text);
  assert.equal(sizeOf({ additions: 3, deletions: 1, files: 1 }), "+3 −1 in 1 file");
});

test("issues: unanswered first, and free means no assignee and no pull request", () => {
  const issue = (number: number, more: object = {}) => ({ number, title: "t", url: "u", author: "a", createdAt: "2026-12-01T00:00:00Z", comments: 0, assigned: false, hasPull: false, labels: [], ...more });
  const all = [issue(1, { comments: 3 }), issue(2), issue(3, { hasPull: true }), issue(4, { assigned: true })];
  const numbers = (groups: { title: string; data: { number: number }[] }[]) => groups.map((g) => [g.title, g.data.map((i) => i.number)]);
  assert.deepEqual(numbers(groupIssues(all, null)), [["No answer yet", [2, 3, 4]], ["Being discussed", [1]]]);
  assert.deepEqual(numbers(groupIssues(all, "free")), [["No answer yet", [2]], ["Being discussed", [1]]]);
  const joined = addIssues({ total: 9, issues: [issue(1), issue(2)], next: "a" }, { total: 8, issues: [issue(2), issue(5)] });
  assert.deepEqual([joined.issues.map((i) => i.number), joined.next, joined.total], [[1, 2, 5], undefined, 8]);
});

test("search looks at the title, the author and the number", () => {
  const pulls = [pull(1, { title: "Dark mode", author: "hubot" }), pull(12, { title: "Fix the dark icon" }), pull(3, { title: "Docs" })];
  const numbers = (query: string) => searchBoard(pulls, query).map((p) => p.number);
  assert.deepEqual([numbers(" DARK "), numbers("dark hubot"), numbers("#12"), numbers("ann"), numbers(""), numbers("none")], [[1, 12], [1], [12], [12, 3], [1, 12, 3], []]);
});

test("people who wait more than a week for a review are counted once, without bots", () => {
  const now = Date.parse("2026-12-30T00:00:00Z");
  const old = "2026-12-20T00:00:00Z";
  const pulls = [pull(1, { since: old }), pull(2, { since: old }), pull(3, { since: old, isBot: true, author: "bot" }), pull(4, { since: old, stage: "author", author: "bob" }), pull(5, { since: "2026-12-29T00:00:00Z", author: "eve" })];
  assert.equal(waitingLongest(pulls, true, now), "1 person has waited more than a week for a review");
  assert.equal(waitingLongest([...pulls, pull(6, { since: old, author: "hubot" })], false, now), "At least 2 people have waited more than a week for a review");
  assert.equal(waitingLongest([pull(5, { since: "2026-12-29T00:00:00Z" })], true, now), null);
});

test("what was closed leaves the board and its counts, also when more is open than was read", () => {
  const issue = { number: 7, title: "t", url: "u", author: "a", createdAt: "2026-12-01T00:00:00Z", comments: 0, assigned: false, labels: [] };
  const board: Board = { owner: "Octocat", repo: "notes-app", url: "u", totalPulls: 40, totalIssues: 1, pulls: [pull(1), pull(2)], issues: [issue] };
  const left = withoutGone(board, new Set([itemKey({ owner: "octocat", repo: "notes-app" }, 2), itemKey(board, 7), itemKey({ owner: "octocat", repo: "other" }, 1)]));
  assert.deepEqual([left.pulls.map((p) => p.number), left.totalPulls, left.issues, left.totalIssues], [[1], 39, [], 0]);
});
