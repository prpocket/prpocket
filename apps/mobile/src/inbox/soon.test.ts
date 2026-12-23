import assert from "node:assert/strict";
import { test } from "node:test";
import { groupComments, openConversations } from "./review.ts";
import { commentOf, InOrder, isSending, replyOf, settled, type Soon, withPerson, withSoon } from "./soon.ts";
import type { PrThread } from "./types.ts";

const at = "2026-12-23T10:00:00Z";
const said = (id: string, thread: string, more: Partial<PrThread> = {}): PrThread =>
  ({ id, author: "boss", isBot: false, body: "Why?", path: "a.ts", line: 3, url: "u", at: "2026-12-22T10:00:00Z", conversation: thread, thread, resolved: false, canReply: true, canResolve: true, ...more });
const threads = [said("1", "T1"), said("2", "T1", { author: "me" }), said("3", "T2")];

test("a conversation leaves the open ones at once, and is back when GitHub refuses", () => {
  const soon: Soon = { key: "k", thread: "T1", resolved: true };
  const open = (all: readonly PrThread[]) => openConversations(groupComments(all), "me").map((c) => c.thread);
  assert.deepEqual(open(withSoon(threads, [soon])), ["T2"]);
  assert.deepEqual(open(withSoon(threads, [])).sort(), ["T1", "T2"]);
  assert.deepEqual(settled(threads, soon), withSoon(threads, [soon]));
  assert.equal(threads[0].resolved, false, "what was loaded is never changed");
});

test("a reply stands last in its own conversation, and says that it is on its way until it is not", () => {
  const soon = replyOf(threads, "T1", "k", "me", "Done", at)!;
  const [first] = groupComments(withSoon(threads, [soon]));
  assert.deepEqual([first.thread, first.comments.map((c) => c.body), first.line], ["T1", ["Why?", "Why?", "Done"], 3]);
  assert.equal(isSending(first.comments[2]), true);
  const sent = groupComments(settled(threads, soon))[0].comments[2];
  assert.deepEqual([sent.author, sent.body, isSending(sent)], ["me", "Done", false]);
  assert.equal(replyOf(threads, "gone", "k", "me", "Done", at), null);
});

test("a new comment stands on its own, and holds up no conversation", () => {
  const all = groupComments(withSoon(threads, [commentOf("k", "me", "Hello", at, "u")]));
  assert.deepEqual(all.map((c) => c.comments.length), [1, 2, 1]);
  assert.deepEqual([all[0].thread, all[0].comments[0].body, isSending(all[0].comments[0])], [undefined, "Hello", true]);
});

test("two things on their way don't undo each other", () => {
  const reply = replyOf(threads, "T2", "a", "me", "Done", at)!;
  const both = withSoon(threads, [reply, { key: "b", thread: "T2", resolved: true }]);
  assert.deepEqual(both.filter((t) => t.thread === "T2").map((t) => t.resolved), [true, true]);
});

test("adding or taking off someone can be taken back", () => {
  const people = [{ login: "ann" }];
  const more = withPerson(people, { login: "bob" }, true);
  assert.deepEqual(more.map((p) => p.login), ["ann", "bob"]);
  assert.deepEqual(withPerson(more, { login: "Bob" }, true), more);
  assert.deepEqual(withPerson(more, { login: "BOB" }, false), people);
});

test("things are sent in order, and one that is refused doesn't stop the next", async () => {
  const queue = new InOrder();
  const log: string[] = [];
  queue.add(async () => { await new Promise((done) => setTimeout(done, 5)); log.push("first", String(queue.waiting)); }, () => log.push("never"));
  queue.add(async () => { throw new Error("no"); }, (e) => log.push((e as Error).message));
  queue.add(async () => void log.push("last"), () => log.push("never"));
  assert.equal(queue.waiting, 3);
  assert.equal(await queue.done, false);
  assert.deepEqual([log, queue.waiting], [["first", "3", "no", "last"], 0]);
  assert.equal(await new InOrder().done, true);
});
