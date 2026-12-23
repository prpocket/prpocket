import assert from "node:assert/strict";
import { test } from "node:test";
import { againOf, byDay, linesOf, shareText, stateLabel, takeTurns, weekStats, whereOf } from "./history.ts";
import type { RunLine, RunView } from "./types.ts";

const about = { kind: "pr", owner: "octocat", repo: "notes-app", number: 12, title: "Fix dates" } as const;
const line = (change: Partial<RunLine> = {}): RunLine => ({ id: "r", state: "confirmed", mode: "change", about, asked: "Fix the **test**", createdAt: "2026-12-22T10:00:00Z", ...change });

test("asks about a few runs at a time, and about every one in turn", () => {
  assert.deepEqual(takeTurns(["a", "b"], 7), ["a", "b"]);
  const ids = ["a", "b", "c", "d", "e"];
  assert.deepEqual([takeTurns(ids, 0), takeTurns(ids, 1)], [["a", "b", "c"], ["d", "e", "a"]]);
});

test("says what a run is about, also when little is known", () => {
  assert.equal(whereOf(line()), "notes-app #12");
  assert.equal(whereOf({ about: { kind: "pr", owner: "me", repo: "notes-app" }, branch: "fix-dates" }), "notes-app · fix-dates");
  assert.equal(whereOf({}), "A pull request");
  assert.deepEqual(linesOf(line({ result: "Dates use\n\nthe `local` time." })), { title: "Fix dates", detail: "Dates use the local time." });
  assert.deepEqual(linesOf(line()), { title: "Fix dates", detail: "Fix the test" });
  assert.deepEqual(linesOf(line({ about: undefined })), { title: "Fix the test", detail: "" });
  assert.equal(stateLabel(line({ about: { ...about, kind: "issue" } })), "Pushed to your branch");
});

test("groups by the user's own days, in order", () => {
  const now = new Date(2026, 11, 22, 9).getTime();
  const on = (day: number, hour: number, id: string) => line({ id, createdAt: new Date(2026, 11, day, hour).toISOString() });
  const days = byDay([on(22, 8, "a"), on(22, 0, "b"), on(21, 23, "c"), on(10, 12, "d")], now);
  assert.deepEqual(days.map((d) => d.data.map((r) => r.id).join("")), ["ab", "c", "d"]);
  assert.deepEqual(days.slice(0, 2).map((d) => d.title), ["Today", "Yesterday"]);
  assert.match(days[2].title, /10/);
});

test("the week is only summed up when there was one", () => {
  assert.equal(weekStats(undefined), null);
  assert.equal(weekStats({ changes: 0, pushed: 0, answers: 0 }), null);
  assert.deepEqual(weekStats({ changes: 1, pushed: 0, answers: 2 })?.map((s) => `${s.count} ${s.label}`), ["1 change made", "0 pushed", "2 questions answered"]);
});

test("running again keeps the words and asks for fresh check output", () => {
  assert.deepEqual(againOf({ instruction: "Fix it" }), { words: "Fix it", includeFailures: false });
  assert.deepEqual(againOf({ instruction: 'Fix it\n\nFailing checks: lint\n\nOutput of the failing check "lint":\nError' }), { words: "Fix it\n\nFailing checks: lint", includeFailures: true });
});

const run = (change: Partial<RunView>): RunView => ({ id: "r", state: "staged", mode: "change", about, instruction: "my secret plan", logUrl: "https://github.com/me/notes-app/actions/runs/1", createdAt: "", ...change });

test("shares the report as plain text, without what the user asked, tokens or log links", () => {
  const token = `ghp_${"a".repeat(36)}`;
  const text = shareText(run({
    report: {
      summary: `Dates use the **local** time. See https://github.com/me/notes-app/actions/runs/1/job/2 and ${token}.`,
      items: [{ status: "done", text: "Fixed `a.js`" }, { status: "not_done", text: "Docs" }],
      tests: { result: "passed", note: "12 tests" },
      unsure: ["Is UTC wanted?"],
    },
  }));
  assert.equal(text, `Claude's report for octocat/notes-app#12: Fix dates
This change was not pushed yet.

Dates use the local time. See [log link removed] and [token removed].

Done: Fixed a.js
Not done: Docs

Tests passed: 12 tests

To check:
Is UTC wanted?

Written by Claude. It can be wrong.`);
});

test("shares answers, and nothing when there is nothing to share", () => {
  assert.match(shareText(run({ mode: "ask", state: "answered", answer: "It parses dates." })) ?? "", /^Claude's answer about octocat\/notes-app#12: Fix dates\n\nIt parses dates\./);
  assert.doesNotMatch(shareText(run({ state: "confirmed", report: { summary: "x", items: [], unsure: [] } })) ?? "", /not pushed/);
  assert.equal(shareText(run({ state: "failed", reason: "why" })), null);
});
