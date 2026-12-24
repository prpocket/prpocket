import { test } from "node:test";
import assert from "node:assert/strict";
import type { Stage } from "./stages.ts";
import { doingOf, nameStages, type Work } from "./work.ts";

const work = (instruction: string, more: Partial<Work> = {}): Work => ({ instruction, mode: "change", onIssue: false, follows: false, ...more });

test("a change is named after what was asked", () => {
  const rows: [string, string, Partial<Work>?][] = [
    ["Merge the project's latest code into this branch and resolve the conflicts. Afterwards check that the tests pass.", "Resolving the conflicts"],
    ["Find out why the checks below fail and fix the cause in this branch. Do not delete a test.\n\nFailing checks: Lint", "Fixing the failing checks"],
    ["Fix the following on this branch.\n\nFailing checks: Lint", "Fixing the failing checks"],
    ["Fix the following on this branch.\n\nReview comment from ann on a.ts:\nAdd docs", "Working on the review comments"],
    ["Make the changes a maintainer asked for in the review comments below. Update or add tests where behaviour changes.", "Working on the review comments"],
    ["Add tests for what this pull request changes.", "Adding tests"],
    ["Rename the button to Save", "Making the change"],
    ["Rename the button\n\nReview comment from ann:\nPlease add tests", "Making the change"],
    ["Solve issue #4: Broken export", "Working on the issue", { onIssue: true }],
    ["Use a shorter name", "Continuing the change", { follows: true }],
  ];
  for (const [words, label, more] of rows) assert.equal(doingOf(work(words, more)), label, words);
});

test("a question is never called a change", () => {
  const rows: [string, string, Partial<Work>?][] = [
    ["What this PR is about?", "Reading the pull request"],
    ["Explain this pull request\n\nHelp me review it.", "Reading the pull request"],
    ["Why do the checks below fail? Say whether this branch caused it.", "Looking into the failing checks"],
    ["Draft a short, friendly answer to each of the review comments below.", "Writing a draft"],
    ["Give a second opinion on your change", "Reviewing the change"],
    ["Where is the total rounded?", "Reading the code"],
    ["Which one is this?", "Looking at your picture", { pictures: 1 }],
    ["Why do the checks fail?", "Looking into the failing checks", { pictures: 2 }],
    ["Which files is this about?", "Reading the issue and the code", { onIssue: true }],
  ];
  for (const [words, label, more] of rows) assert.equal(doingOf(work(words, { mode: "ask", ...more })), label, words);
});

test("the last step only counts as failed once the run is over", () => {
  const stages: Stage[] = [{ label: "Making the change", state: "done", seconds: 3 }, { label: "Checking the result", state: "failed", startedAt: "t", seconds: 0 }];
  assert.deepEqual(nameStages(stages, work("Add tests"), false), [{ label: "Adding tests", state: "done", seconds: 3 }, { label: "Checking the result", state: "running", startedAt: "t" }]);
  assert.equal(nameStages(stages, work("Add tests"), true)[1].state, "failed");
  assert.equal(nameStages(stages, work("Why?", { mode: "ask" }), true)[1].label, "Bringing you the answer");
});
