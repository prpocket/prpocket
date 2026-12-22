import { test } from "node:test";
import assert from "node:assert/strict";
import { addReply, insertReply, MAX_REPLIES, MAX_REPLY, readReplies, STARTERS } from "./replies.ts";

test("starters are offered until the list was changed, also when it was emptied", () => {
  for (const nothing of [null, "", "{", "7"]) assert.equal(readReplies(nothing), STARTERS);
  assert.deepEqual(readReplies("[]"), []);
  assert.deepEqual(readReplies('[{"id":"a","text":"Hi"},{"id":"b","text":" "},null,{"text":"x"}]'), [{ id: "a", text: "Hi" }]);
});

test("a reply is added once, trimmed, within limits", () => {
  const one = addReply([], "  Hi ", "a")!;
  assert.deepEqual(one, [{ id: "a", text: "Hi" }]);
  assert.equal(addReply(one, "Hi", "b"), null);
  assert.equal(addReply(one, " ", "b"), null);
  assert.equal(addReply(one, "x".repeat(MAX_REPLY + 1), "b"), null);
  assert.equal(addReply(Array.from({ length: MAX_REPLIES }, (_, i) => ({ id: `${i}`, text: `${i}` })), "new", "b"), null);
});

test("a reply never replaces what is already written", () => {
  assert.equal(insertReply(" ", "Hi"), "Hi");
  assert.equal(insertReply("First.\n", "Hi"), "First.\n\nHi");
});
