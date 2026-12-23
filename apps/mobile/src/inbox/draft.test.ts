import assert from "node:assert/strict";
import { test } from "node:test";
import { commentOn, type DraftComment, draftText, hasSuggestion, isUnsent, NO_DRAFT, placeAgain, putComment, suggest } from "./draft.ts";
import { parsePatch } from "./logic.ts";

const PATCH = "@@ -3,3 +3,3 @@ fn()\n a\n-b\n+c\r\n }";
const on = (line: number, code: string, more: Partial<DraftComment> = {}): DraftComment => ({ path: "a.ts", line, side: "RIGHT", body: "Why?", code, ...more });
const file = (patch?: string, path = "a.ts") => ({ path, additions: 1, deletions: 1, ...(patch === undefined ? {} : { patch }) });

test("a comment goes on the side of the line that was tapped", () => {
  assert.deepEqual(parsePatch(`${PATCH}\n\\ No newline at end of file`).map((l) => commentOn("a.ts", l)).map((c) => c && [c.side, c.line, c.code]), [
    null, ["RIGHT", 3, "a"], ["LEFT", 4, "b"], ["RIGHT", 4, "c"], ["RIGHT", 5, "}"], null,
  ]);
});

test("one comment per line and side, and an emptied one is gone", () => {
  let list = putComment([], on(4, "c"));
  list = putComment(list, on(4, "b", { side: "LEFT" }));
  list = putComment(list, on(4, "c", { body: "Changed" }));
  assert.deepEqual(list.map((c) => [c.side, c.body]), [["RIGHT", "Changed"], ["LEFT", "Why?"]]);
  assert.deepEqual(putComment(list, on(4, "c", { body: " " })).map((c) => c.side), ["LEFT"]);
  assert.equal(isUnsent({ ...NO_DRAFT, event: "approve", body: " " }), false);
  assert.equal(isUnsent({ ...NO_DRAFT, comments: list }), true);
});

test("a suggestion starts from the line, also when the line has a fence of its own", () => {
  assert.equal(suggest("", "  let a = 1;"), "```suggestion\n  let a = 1;\n```");
  assert.equal(suggest("Shorter:\n", "x"), "Shorter:\n\n```suggestion\nx\n```");
  const fenced = suggest("", "```ts");
  assert.equal(fenced, "````suggestion\n```ts\n````");
  assert.equal(hasSuggestion(fenced), true);
  assert.equal(hasSuggestion("a suggestion"), false);
});

test("after new commits a comment follows its line, or is marked as lost", () => {
  const place = (comment: DraftComment, ...files: ReturnType<typeof file>[]) => {
    const [{ line, lost }] = placeAgain([comment], files);
    return [line, lost];
  };
  assert.deepEqual(place(on(4, "c"), file(PATCH)), [4, undefined]);
  assert.deepEqual(place(on(9, "c", { lost: true }), file(PATCH)), [4, undefined]);
  assert.deepEqual(place(on(4, "gone"), file(PATCH)), [4, true]);
  assert.deepEqual(place(on(4, "c", { side: "LEFT" }), file(PATCH)), [4, true]);
  // The same text twice: guessing could put it on the wrong line.
  assert.deepEqual(place(on(9, "}"), file("@@ -1,2 +1,2 @@\n }\n }")), [9, true]);
  assert.deepEqual(place(on(2, "}"), file("@@ -1,2 +1,2 @@\n }\n }")), [2, undefined]);
  assert.deepEqual(place(on(4, "c"), file()), [4, true]);
  // Two comments never end up on one line, and a lost one doesn't stand in the way of a new one.
  const both = placeAgain([on(4, "c", { body: "First" }), on(9, "c", { body: "Second" })], [file(PATCH)]);
  assert.deepEqual(both.map((c) => [c.line, c.lost]), [[4, undefined], [9, true]]);
  assert.equal(putComment(both, on(9, "new")).length, 3);
  assert.deepEqual(place(on(4, "c"), file(PATCH, "b.ts")), [4, true]);
});

test("everything written can be taken along as text", () => {
  assert.equal(draftText({ event: "comment", body: "Nice.\n", comments: [on(4, "c"), on(7, "b", { side: "LEFT", body: "Keep it " })] }), "Nice.\n\na.ts line 4:\nWhy?\n\na.ts line 7 (removed):\nKeep it");
});
