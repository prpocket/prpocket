import assert from "node:assert/strict";
import { test } from "node:test";
import { chatsOf, filterChats, greeting, resultOf, titleOf } from "./chats.ts";
import type { RunLine } from "./types.ts";

const run = (id: string, follows?: string, more: Partial<RunLine> = {}): RunLine => ({ id, state: "answered", mode: "ask", asked: `ask ${id}`, createdAt: "2026-12-22T10:00:00Z", ...(follows ? { follows } : {}), ...more });

test("a follow-up joins what it follows, across the lists", () => {
  const [waiting, items] = chatsOf([[run("d", "c")], [run("c", "a"), run("b"), run("a")]]);
  assert.deepEqual(waiting.map((c) => [c.last.id, c.first.id, c.messages]), [["d", "a", 3]]);
  assert.deepEqual(items.map((c) => c.last.id), ["b"]);
});

test("one whose start isn't loaded stands alone, and a circle ends", () => {
  assert.deepEqual(chatsOf([[run("b", "gone")]])[0].map((c) => [c.last.id, c.messages]), [["b", 1]]);
  assert.deepEqual(chatsOf([[run("a", "b"), run("b", "a"), run("c", "b")]])[0].map((c) => c.last.id), ["c"]);
});

test("a chat is named after what was asked first", () => {
  assert.equal(titleOf("Rename openLink."), "Rename openLink");
  assert.equal(titleOf("Give a second opinion on your change\n\nRead it as a strict reviewer"), "Give a second opinion on your change");
  assert.equal(titleOf("Merge the project's latest code into this branch and resolve the conflicts. Keep what this pull request does and what the project changed."), "Merge the project's latest code into this branch and resolve the conflicts");
  assert.equal(titleOf(""), "");
});

test("searches what was asked, answered and where", () => {
  const chats = chatsOf([[run("a", undefined, { asked: "Why does it fail?", result: "Because of the path", about: { kind: "pr", owner: "o", repo: "notes-app", number: 12, title: "Share" } }), run("b")]])[0];
  assert.deepEqual(filterChats(chats, "notes-app PATH").map((c) => c.last.id), ["a"]);
  assert.equal(filterChats(chats, "").length, 2);
});

test("a result reads as Claude's own words", () => {
  assert.equal(resultOf({ result: "Claude said: It **splits**\n\nthe total." }), "It splits the total.");
  assert.equal(resultOf({ result: "GitHub did not start the workflow." }), "GitHub did not start the workflow.");
  assert.equal(resultOf({}), "");
});

test("greets by the time of day", () => {
  assert.deepEqual([greeting(2, "mona"), greeting(9, "mona"), greeting(13, null), greeting(20, "mona")], ["Good evening, mona", "Good morning, mona", "Good afternoon", "Good evening, mona"]);
});
