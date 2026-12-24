import assert from "node:assert/strict";
import { test } from "node:test";

import { confirmAnswers, type Draft, draftFor, quoted, quotesSomething, sendAnswers, toAnswer } from "./answers.ts";
import { createDemo } from "./demo.ts";
import { ApiError } from "./http.ts";
import { attachComment, buildInstruction } from "./logic.ts";
import { attachConversation, groupComments } from "./review.ts";
import type { PrThread, RunReport } from "./types.ts";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 0, minute)).toISOString();
const inline = (name: string, body: string, more: Partial<PrThread> = {}): PrThread => ({
  id: name, author: "hubot", isBot: false, body, path: `src/${name}.ts`, line: 4, url: "https://github.com/o/r/pull/1", at: at(1),
  conversation: name, thread: `T-${name}`, resolved: false, canReply: true, canResolve: true, ...more,
});
const ask = (threads: PrThread[], words = "Fix these.") => buildInstruction(words, groupComments(threads).flatMap((c) => attachConversation(c) ?? []));
const report = (...items: RunReport["items"]): RunReport => ({ summary: "", items, unsure: [] });
const names = (list: { path?: string }[]) => list.map((c) => c.path).sort();
const run = (instruction: string, more: { report?: RunReport } = {}) => ({ instruction, createdAt: at(10), ...more });

test("finds quoted conversations although their line moved and someone replied since", () => {
  const before = [inline("a", "Rename `this` (please?)\n\nIt is confusing."), inline("a", "Agreed", { id: "a2", author: "octocat", at: at(2) }), inline("b", "Add a check")];
  const after = [...before.map((t) => ({ ...t, line: undefined, outdated: true })), inline("a", "Any news?", { id: "a3", at: at(20) }), inline("c", "Not part of it")];
  assert.deepEqual(names(quoted(ask(before), groupComments(after))), ["src/a.ts", "src/b.ts"]);
  const single = buildInstruction("Fix it.", [attachComment(before[2])]);
  assert.deepEqual(names(quoted(single, groupComments(after))), ["src/b.ts"]);
  assert.deepEqual([quotesSomething(single), quotesSomething(ask(before)), quotesSomething("Review the comments")], [true, true, false]);
});

test("leaves out what isn't certain: an edited comment, and two that read the same", () => {
  const twins = [inline("x", "Same here", { conversation: "1", thread: "1", id: "1", line: 4 }), inline("x", "Same here", { conversation: "2", thread: "2", id: "2", line: 9 })];
  assert.deepEqual(quoted(ask([twins[0]]), groupComments(twins)), []);
  assert.deepEqual(quoted(ask([inline("a", "Rename it")]), groupComments([inline("a", "Rename it and test it")])), []);
  assert.deepEqual(quoted("Fix a.ts, as hubot said: Rename it", groupComments([inline("a", "Rename it")])), []);
});

test("the start of a longer comment, or a quote inside one, is not another conversation", () => {
  const short = inline("a", "Rename it", { conversation: "1", thread: "1", id: "1" });
  const long = inline("a", `Rename it\n\nReview comment from hubot on src/b.ts line 4:\nAdd a check`, { conversation: "2", thread: "2", id: "2" });
  assert.deepEqual(quoted(ask([long]), groupComments([short, long, inline("b", "Add a check")])).map((c) => c.thread), ["2"]);
});

test("offers only open conversations that the user can answer and hasn't answered yet", () => {
  const threads = [
    inline("open", "One"), inline("resolved", "Two", { resolved: true }), inline("unsaid", "Three", { resolved: undefined }), inline("locked", "Four", { canReply: false }),
    inline("answered", "Five"), inline("general", "Six", { path: undefined, conversation: undefined, thread: undefined }),
  ];
  const later = [...threads, inline("answered", "Done.", { id: "r", author: "Octocat", at: at(20) })];
  assert.deepEqual(names(toAnswer([run(ask(threads))], { threads: later }, "octocat")), ["src/open.ts"]);
  // A follow-up quotes nothing itself, but the change it builds on did.
  assert.deepEqual(names(toAnswer([run("Shorter, please"), run(ask(threads))], { threads: later }, "octocat")), ["src/open.ts"]);
});

test("doesn't tick what the report says isn't done", () => {
  const threads = [inline("a", "Please show an error when the link can't be made."), inline("b", "Call it createShareLink?"), inline("c", "Is this safe?")];
  const items: RunReport["items"] = [{ status: "not_done", text: "Show an error in the dialog" }, { status: "partly", text: "src/c.ts: needs a decision" }, { status: "done", text: "Rename to createShareLink" }];
  const answers = toAnswer([run(ask(threads), { report: report(...items) })], { threads }, "octocat");
  assert.deepEqual(answers.filter((a) => !a.undone).map((a) => a.path), ["src/b.ts"]);
  assert.deepEqual(draftFor(answers.find((a) => a.undone)!), { on: false, words: "Done.", resolve: true });
  assert.equal(draftFor({ undone: false, canResolve: false }, "0123456789abcdef").words, "Done in 0123456.");
});

test("sends each reply once, keeps what failed, and goes on only when the next one can work", async () => {
  const calls: string[] = [];
  const fail: Record<string, ApiError> = { "reply b": new ApiError("invalid_request", 400, "Locked."), "resolve c": new ApiError("github_error", 502, "No answer."), "reply d": new ApiError("network", 0, "No connection.") };
  const act = async (what: string) => {
    calls.push(what);
    if (fail[what]) throw fail[what];
  };
  const source = { replyTo: (_: string, thread: string) => act(`reply ${thread}`), setResolved: (_: string, thread: string) => act(`resolve ${thread}`) };
  const after: Record<string, Draft> = {};
  const send = (list: { thread: string; draft: Draft }[]) => sendAnswers(source, "p", list, (thread, draft) => (after[thread] = draft));
  const draft: Draft = { on: true, words: "Done.", resolve: true };
  await send(["a", "b", "c", "d", "e"].map((thread) => ({ thread, draft })));
  assert.deepEqual(calls, ["reply a", "resolve a", "reply b", "reply c", "resolve c", "reply d"]);
  assert.deepEqual([after.a.done, after.b.error, after.b.on, after.c.replied, after.c.done], [true, "Locked.", true, true, undefined]);
  // It may be on GitHub, so it has to be ticked again on purpose.
  assert.equal(after.d.on, false);
  assert.equal(after.e, undefined);

  calls.length = 0;
  delete fail["resolve c"];
  await send([{ thread: "c", draft: after.c }]);
  assert.deepEqual([calls, after.c.done, after.c.error], [["resolve c"], true, undefined]);
});

test("the question says where it goes and who can see it", () => {
  const pr = { owner: "octocat", repo: "notes-app", number: 7 };
  const draft: Draft = { on: true, words: "Done.", resolve: true };
  const both = confirmAnswers([draft, { ...draft, resolve: false }], pr);
  assert.equal(both.title, "Reply to 2 conversations?");
  assert.match(both.message, /octocat\/notes-app #7, posted as you\. Everyone who can see it can read it\. 1 of them is also marked as resolved/);
  assert.equal(confirmAnswers([{ ...draft, replied: true }], pr).title, "Resolve 1 conversation?");
});

test("the demo's change has reviewers to answer once it is pushed", async () => {
  const demo = createDemo({ delay: 0 });
  const before = await demo.get("demo-a");
  await demo.confirmRun("demo-run-2", (await demo.getRun("demo-run-2")).stagedSha!);
  const pushed = await demo.getRun("demo-run-2");
  const open = async () => toAnswer([pushed], await demo.get("demo-a"), "octocat");
  assert.deepEqual((await open()).map((a) => a.undone), [false, false]);
  assert.notEqual((await demo.get("demo-a")).headSha, before.headSha);
  const [first] = await open();
  await sendAnswers(demo, "demo-a", [{ thread: first.thread, draft: draftFor(first) }], () => undefined);
  assert.equal((await open()).length, 1);
});
