import assert from "node:assert/strict";
import { test } from "node:test";
import type { Work } from "./inbox/auto.ts";
import { createDemo } from "./inbox/demo.ts";
import type { PrSummary } from "./inbox/types.ts";
import { byWaiting, firstMode, firstPart, fitsMode, MODE_LIST, MODES, otherMode, readMode, waitingText, worksFor } from "./modes.ts";

const pr = (repo: string, badges: PrSummary["badges"], role: PrSummary["role"] = "reviewer"): PrSummary =>
  ({ id: `${repo}-${badges}`, owner: "octocat", repo, number: 1, title: "Say hello", updatedAt: "2026-01-01T00:00:00Z", role, badges }) as PrSummary;

test("a stored mode that isn't known counts as none", () => {
  assert.deepEqual([readMode("maintaining"), readMode("both"), readMode("title"), readMode(null)], ["maintaining", null, null, null]);
  assert.deepEqual(MODE_LIST.map(otherMode), ["maintaining", "contributing"]);
});

test("starts in maintaining only with reviews waiting and nothing of one's own, and waits for both lists", () => {
  const waiting = [pr("notes-app", ["review_requested"])];
  assert.equal(firstMode(null, waiting), null);
  assert.equal(firstMode([], null), null);
  assert.equal(firstMode([], waiting), "maintaining");
  assert.equal(firstMode([pr("ui-kit", [], "author")], waiting), "contributing");
  assert.equal(firstMode([], [pr("notes-app", ["stale"])]), "contributing");
  assert.equal(firstMode([], []), "contributing");
});

test("says what waits in the other mode", () => {
  assert.equal(waitingText("maintaining", 0), null);
  assert.equal(waitingText("maintaining", 1), "1 pull request waits for your review.");
  assert.equal(waitingText("contributing", 1), "1 of your pull requests needs something from you.");
  assert.equal(waitingText("contributing", 3), "3 of your pull requests need something from you.");
});

test("projects with reviews waiting come first, the others keep their order", () => {
  const projects = ["docs-site", "ui-kit", "Notes-App"].map((repo) => ({ owner: "octocat", repo }));
  const reviews = [pr("notes-app", ["new_commits"]), pr("notes-app", ["review_requested"]), pr("ui-kit", ["approved"])];
  assert.deepEqual(byWaiting(projects, reviews).map(({ project, waiting }) => [project.repo, waiting]), [["Notes-App", 2], ["docs-site", 0], ["ui-kit", 0]]);
});

test("a project opens with what there is to do in the mode", () => {
  assert.equal(firstPart("maintaining", 5, true), "pulls");
  assert.equal(firstPart("contributing", 5, false), "issues");
  assert.equal(firstPart("contributing", 0, true), "issues");
  assert.equal(firstPart("contributing", 0, false), "pulls");
});

test("the AI tab starts with the mode's own work, and can still reach the rest", () => {
  const works = (["mine", "mine", "review", "issue"] as const).map((kind, i): Work => ({ kind, id: String(i), owner: "octocat", repo: "notes-app", number: i, title: "" }));
  assert.deepEqual(worksFor("contributing", works).map((w) => w.id), ["0", "1", "2", "3"]);
  assert.deepEqual(worksFor("maintaining", works).map((w) => w.id), ["2", "0", "1", "3"]);
  assert.deepEqual(works.filter((w) => fitsMode("maintaining", w)).map((w) => w.kind), ["review", "issue"]);
  assert.deepEqual(works.filter((w) => fitsMode("contributing", w)).map((w) => w.kind), ["mine", "mine", "issue"]);
});

test("the demo has something waiting in both modes", async () => {
  const source = createDemo({ delay: 0 });
  const lists = await Promise.all(MODE_LIST.map((mode) => source.list(undefined, MODES[mode].role)));
  assert.ok(lists.every(({ items }) => items.length > 0));
  assert.equal(firstMode(lists[0].items, lists[1].items), "contributing");
});
