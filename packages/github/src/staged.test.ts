import assert from "node:assert/strict";
import { test } from "node:test";
import { decidedFiles, messageFor, noteFor } from "./staged.ts";

const file = (path: string, patch?: string, more = {}) => ({ path, additions: 1, deletions: 0, status: "modified", sha: path, ...(patch ? { patch } : {}), ...more });

test("a message keeps the work and drops the credit to Claude", () => {
  assert.equal(messageFor([{ message: "Fix total\n\nRounds once.\n\nCo-authored-by: Claude <noreply@anthropic.com>\n" }]), "Fix total\n\nRounds once.");
  assert.equal(messageFor([{ message: "Fix\n\nCo-authored-by: Ada <ada@example.test>" }]), "Fix\n\nCo-authored-by: Ada <ada@example.test>");
  assert.equal(messageFor([{ message: "Fix total\n\nlong" }, { message: "Add a test" }]), "Fix total\n\n- Add a test");
  assert.equal(messageFor([{ message: "Co-authored-by: Claude <x>" }]), "Update");
});

test("a new name is said, together with what a merge did", () => {
  assert.deepEqual(noteFor(file("b", "x")), {});
  assert.deepEqual(noteFor(file("b", "x", { from: "a", status: "renamed" })), { note: "Renamed from a." });
  assert.deepEqual(noteFor(file("b", "x", { from: "a", status: "copied", note: "Kept." })), { note: "Copied from a. Kept." });
});

test("a file whose own change reads the same after the merge is left out", () => {
  const before = [file("a", "@@ -1,2 +1,3 @@ f()\n x\n+y")];
  const after = [file("a", "@@ -9,2 +9,3 @@ g()\n x\n+y")];
  assert.deepEqual(decidedFiles(before, after, [file("a", "p"), file("from-dev", "q")]), []);
});

test("shows a resolved file as the merge changed it", () => {
  const shown = decidedFiles([file("a", "@@\n+y")], [file("a", "@@\n+z")], [file("a", "merge patch")]);
  assert.deepEqual(shown.map((f) => [f.path, f.patch, f.note]), [["a", "merge patch", undefined]]);
});

test("shows work that went missing on either side, and files added by hand", () => {
  const lost = decidedFiles([file("a", "@@\n+y")], [], [file("a", "back to dev")]);
  assert.match(lost[0].note ?? "", /own change to this file is gone/);
  const dropped = decidedFiles([], [file("b", "@@\n-dev line")], []);
  assert.equal(dropped[0].patch, "@@\n-dev line");
  assert.match(dropped[0].note ?? "", /kept as it was/);
  assert.equal(decidedFiles([], [file("c", "@@\n+new", { status: "added" })], [file("c", "@@\n+new")]).length, 1);
});

test("a file GitHub shows no patch for counts as decided, unless the PR added it and it is identical", () => {
  assert.equal(decidedFiles([file("a.png")], [file("a.png")], []).length, 1);
  const added = file("b.png", undefined, { status: "added" });
  assert.equal(decidedFiles([added], [added], []).length, 0);
  assert.equal(decidedFiles([added], [{ ...added, sha: "other" }], [file("b.png")]).length, 1);
});
