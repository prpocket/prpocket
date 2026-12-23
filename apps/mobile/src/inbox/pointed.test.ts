import assert from "node:assert/strict";
import { test } from "node:test";

import { createDemo } from "./demo.ts";
import { isWhole, openPointed, type Pointed, pointedIn, without } from "./pointed.ts";

const issue = { kind: "issue", owner: "octocat", repo: "notes-app", number: 220 };

test("a link in the words is found, whatever is around it", () => {
  const link = "https://github.com/octocat/notes-app/issues/220";
  assert.deepEqual(pointedIn(link), { ...issue, text: link });
  assert.deepEqual(pointedIn(`Please look at (${link}), it is urgent`), { ...issue, text: link });
  assert.deepEqual(pointedIn("see github.com/octocat/ui-kit/pull/431/files#r1"), { kind: "pull", owner: "octocat", repo: "ui-kit", number: 431, text: "github.com/octocat/ui-kit/pull/431/files#r1" });
  for (const [text, host] of [
    ["https://example.atlassian.net/browse/NOTE-12", "example.atlassian.net"],
    ["https://example.atlassian.net/browse/NOTE-12?focusedCommentId=1", "example.atlassian.net"],
    ["https://example.atlassian.net/jira/software/c/projects/NOTE/boards/1?selectedIssue=NOTE-12", "example.atlassian.net"],
    ["https://example.atlassian.net/jira/software/c/projects/NOTE/issues/NOTE-12", "example.atlassian.net"],
    ["https://issues.apache.org/jira/browse/NOTE-12", "issues.apache.org"],
  ]) {
    assert.deepEqual(pointedIn(text), { kind: "ticket", key: "NOTE-12", host, text }, text);
  }
  for (const nothing of ["", "fix the button", "https://github.com/octocat/notes-app", "https://example.org/browse/", "a/b", "https://example.org/blog/2027-01"]) assert.equal(pointedIn(nothing), null, nothing);
});

test("a key counts alone or for a project whose tickets were seen, so other words are left alone", () => {
  assert.equal(pointedIn("NOTE-12")?.kind, "ticket");
  assert.equal(pointedIn("solve NOTE-12"), null);
  assert.deepEqual(pointedIn("solve NOTE-12", ["NOTE-9"]), { kind: "ticket", key: "NOTE-12", text: "NOTE-12" });
  assert.equal(pointedIn("write it as UTF-8", ["NOTE-9"]), null);
});

test("a link that is still being typed is left alone", () => {
  const typed = "github.com/octocat/notes-app/issues/2";
  const pointed = pointedIn(typed)!;
  assert.equal(isWhole(pointed, typed.slice(0, -1), typed), false);
  assert.equal(isWhole(pointed, typed, `${typed} `), true);
  assert.equal(isWhole(pointed, "", typed), true, "pasted");
  assert.equal(without(`Look at ${typed} please`, pointed), "Look at please");
  const key = pointedIn("NOTE-12")!;
  assert.deepEqual([without("NOTE-12 ", key), without("Solve NOTE-12 first", key)], ["", "Solve NOTE-12 first"]);
});

test("what is pasted opens, and brings its project along when that is new", async () => {
  const demo = createDemo({ delay: 0 });
  assert.deepEqual(await openPointed(demo, pointedIn("https://github.com/octocat/notes-app/issues/220")!), { id: "demo-i220", onIssue: true });
  assert.deepEqual(await openPointed(demo, pointedIn("https://github.com/octocat/api-server/pull/88")!), { id: "demo-b", onIssue: false });
  assert.ok((await demo.listProjects()).items.some((p) => p.repo === "api-server"));
  assert.deepEqual(await openPointed(demo, pointedIn("NOTE-12")!), { id: "demo-NOTE-12", onIssue: true });
  assert.deepEqual(await openPointed(demo, pointedIn("https://jira.example.org/browse/NOTE-9")!), { id: "demo-NOTE-9", onIssue: true });
});

test("the user says which project a ticket belongs to when none is known for it", async () => {
  const demo = createDemo({ delay: 0 });
  const notes = { owner: "octocat", repo: "notes-app" };
  await demo.disconnectJira(notes);
  const pointed = pointedIn("https://jira.example.org/browse/NOTE-12")!;
  assert.deepEqual(await openPointed(demo, pointed), { choose: [notes, { owner: "octocat", repo: "ui-kit" }] });
  assert.deepEqual(await openPointed(demo, pointed, notes), { id: "demo-NOTE-12", onIssue: true });
  assert.deepEqual(await openPointed(demo, pointed), { id: "demo-NOTE-12", onIssue: true }, "from then on it is known");
  const other = pointedIn("https://other.example.org/browse/NOTE-12") as Pointed;
  assert.ok("choose" in (await openPointed(demo, other)), "the same key in another Jira is another ticket");
});
