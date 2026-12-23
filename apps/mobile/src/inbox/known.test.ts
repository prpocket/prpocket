import assert from "node:assert/strict";
import { test } from "node:test";
import { changesNothing, isFresh, Known, parsePending, pendingId, Recent } from "./known.ts";

test("a page read seconds ago is not read again, unless something changed since it was asked for", () => {
  assert.equal(isFresh(undefined, 0, 1000), false);
  assert.equal(isFresh(1000, 0, 2000), true);
  assert.equal(isFresh(1000, 0, 60_000), false);
  assert.equal(isFresh(1000, 1500, 2000), false);
  // The phone's clock was set back.
  assert.equal(isFresh(1000, 0, 500), false);
});

test("opening a page or asking for news is not a change, and everything else is", () => {
  for (const path of ["/prs/refresh", "/projects/octocat/notes-app/pulls/12", "/projects/octocat/notes-app/issues/3", "/me/push-token"]) assert.ok(changesNothing(path), path);
  for (const path of ["/prs/x/runs", "/runs/x/confirm", "/projects/octocat/notes-app", "/projects/octocat/notes-app/labels/12", "/issues/x/close", "/me"]) assert.ok(!changesNothing(path), path);
});

test("a stand-in id names one pull request, and a real id is never taken for one", () => {
  const project = { owner: "octo-cat", repo: "notes.app_2" };
  assert.deepEqual(parsePending(pendingId(project, 12)), { ...project, number: 12 });
  for (const id of ["0b9a8c1e-1111-4222-8333-444455556666", "a~b", "a~b~0x1", "a~../b~1", "a~b~1~2", ""]) assert.equal(parsePending(id), null, id);
});

test("the last few are kept, and reading one again counts as new", () => {
  const recent = new Recent<number>(2);
  recent.set("a", 1, 0);
  recent.set("b", 2, 0);
  recent.set("a", 3, 1);
  recent.set("c", 4, 2);
  assert.deepEqual([recent.get("a")?.value, recent.get("b"), recent.get("c")?.at], [3, undefined, 2]);
});

test("a page opened from a project keeps its title under the real id, until it is gone", () => {
  const known = new Known("u");
  const pending = pendingId({ owner: "octocat", repo: "notes-app" }, 7);
  known.glimpses.set(pending, { owner: "octocat", repo: "notes-app", number: 7, title: "Dark mode" }, 0);
  known.found(pending, "real");
  assert.equal(known.ids.get(pending), "real");
  assert.equal(known.glimpses.get("real")?.value.title, "Dark mode");
  known.lose("real");
  assert.equal(known.ids.get(pending), undefined);
});
