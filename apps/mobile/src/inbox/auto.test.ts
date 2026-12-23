import assert from "node:assert/strict";
import { test } from "node:test";
import { filterWorks, pickAttachments, pickModel, saidPicks, type Work, workIn, workLabel } from "./auto.ts";
import { CONFLICT } from "./logic.ts";

const one = (id: string) => ({ id, title: id, text: id });
const offer = {
  checks: one("checks"),
  conflict: CONFLICT,
  talks: [
    { attachment: one("a"), people: ["hubot"], path: "src/share.ts" },
    { attachment: one("b"), people: ["mona-lisa", "me"] },
  ],
};
const picked = (words: string, from = offer) => pickAttachments(words, from).map((a) => a.id);

test("the words decide what Claude gets to see", () => {
  assert.deepEqual(picked("Why are the tests failing?"), ["checks"]);
  assert.deepEqual(picked("fix the CI"), ["checks"]);
  assert.deepEqual(picked("Resolve the conflicts"), ["conflict"]);
  assert.deepEqual(picked("Do what the reviewers asked for"), ["a", "b"]);
  assert.deepEqual(picked("Do what Mona-Lisa wants"), ["b"]);
  assert.deepEqual(picked("rename it in share.ts"), ["a"]);
  assert.deepEqual(picked("fix everything"), ["checks", "conflict", "a", "b"]);
  assert.deepEqual(picked("Get this ready!"), ["checks", "conflict", "a", "b"]);
});

test("nothing goes along that the words don't mention", () => {
  for (const words of ["", "  ", "Add a comment to this function", "Show an error when the link fails", "Add tests", "Rename mona to lisa", "What does this do?"]) assert.deepEqual(picked(words), [], words);
  assert.deepEqual(picked("fix the CI", { ...offer, checks: null as never }), []);
});

test("another model only when the words call for it", () => {
  assert.equal(pickModel("What does share.ts do?", "ask", []), "faster");
  assert.equal(pickModel("What are the bugs in this?", "ask", []), undefined);
  assert.equal(pickModel("What does this do?", "ask", [one("a")]), undefined);
  assert.equal(pickModel("Refactor the share dialog", "change", []), "stronger");
  assert.equal(pickModel("Merge it", "change", [CONFLICT]), "stronger");
  assert.equal(pickModel("Rename openLink", "change", []), undefined);
  assert.match(saidPicks("ask", "faster"), /only reads.*lighter/);
  assert.match(saidPicks("change", undefined), /before anything is pushed\.$/);
});

const works: Work[] = [
  { kind: "mine", id: "1", owner: "o", repo: "notes-app", number: 214, title: "Share a note" },
  { kind: "review", id: "2", owner: "o", repo: "ui-kit", number: 214, title: "Dark theme" },
  { kind: "mine", id: "3", owner: "o", repo: "ui-kit", number: 5, title: "Focus" },
  { kind: "issue", id: "4", owner: "o", repo: "notes-app", ticket: "NOTE-7", title: "Passkeys" },
];

test("finds what the words are about", () => {
  assert.equal(workIn("fix the checks on #214", works)?.id, "1");
  assert.equal(workIn("fix the checks on ui-kit #214", works)?.id, "2");
  assert.equal(workIn("what is left in ui-kit?", works)?.id, "2");
  assert.equal(workIn("start on note-7", works)?.id, "4");
  assert.equal(workIn("fix #9", works), null);
  assert.deepEqual([workLabel(works[0]), workLabel(works[3])], ["notes-app #214", "notes-app NOTE-7"]);
  assert.deepEqual(filterWorks(works, "ui-kit 214").map((w) => w.id), ["2"]);
});
