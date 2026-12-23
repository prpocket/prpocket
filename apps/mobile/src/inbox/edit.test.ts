import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemo } from "./demo.ts";
import { draftQuestion, isComment, isOwn, lockQuestion, quote, sameText, wholeText, withReaction } from "./edit.ts";
import { ApiError, httpPrSource } from "./http.ts";
import { readable } from "./logic.ts";
import type { PrThread } from "./types.ts";

const item = { owner: "octocat", repo: "notes-app", number: 12 };
const say = (id: string, author: string, more: Partial<PrThread> = {}): PrThread => ({ id, author, isBot: false, body: "x", url: "", at: "2026-12-23T00:00:00Z", ...more });

test("only the user's own comments can be rewritten, and a review is no comment", () => {
  assert.deepEqual([say("c1", "Octocat"), say("rc1", "octocat"), say("r1", "octocat"), say("sending:1", "octocat"), say("c2", "hubot")].map((c) => isOwn(c, "octocat")), [true, true, false, false, false]);
  assert.equal(isOwn(say("c1", "octocat"), null), false);
  assert.equal(isComment(say("sent:1", "octocat")), false);
});

test("a quote keeps what was written before it, and a long one is cut", () => {
  assert.equal(quote({ author: "coderabbitai[bot]", body: "One\n\nTwo" }, ""), "> @coderabbitai wrote:\n> One\n>\n> Two\n\n");
  assert.match(quote({ author: "hubot", body: "x" }, "Hello "), /^Hello\n\n> @hubot/);
  assert.ok(quote({ author: "hubot", body: "x".repeat(5_000) }, "").length < 700);
});

test("a reaction changes one comment, and never goes below nothing", () => {
  const list = [say("c1", "a", { reactions: { heart: 1 } }), say("c2", "b")];
  assert.deepEqual(withReaction(list, "c1", "heart", 1)[0].reactions, { heart: 2 });
  assert.deepEqual(withReaction(list, "c2", "+1", -1).map((t) => t.reactions), [{ heart: 1 }, { "+1": 0 }]);
});

test("a description that reached the page cut off is not taken for the whole", () => {
  assert.deepEqual(wholeText({ title: "A", body: "" }), { title: "A", body: "" });
  assert.equal(wholeText({ title: "A", body: "x".repeat(10_000) }), null);
  assert.equal(wholeText({ title: "A" }), null);
  assert.equal(sameText({ title: "A", body: "1\r\n2" }, { title: "A", body: "1\n2" }), true);
  assert.equal(sameText({ title: "A", body: "1" }, { title: "B", body: "1" }), false);
});

test("every question names the number and the project", () => {
  for (const { title, message } of [true, false].flatMap((on) => [draftQuestion(on, item), lockQuestion(on, item)])) {
    assert.match(title, /#12/);
    assert.match(message, /octocat\/notes-app/);
  }
});

test("a bot's comment made of collapsed sections shows what they are called", () => {
  const bot = "<!-- x -->\n## Review comments\n\n#### Findings\n\n<details>\n<summary>&nbsp;<sub><img src='a'/></sub> · The write is not bound to the tenant.</summary>\n\n<details><summary>More</summary>y</details>\n</details>\n\n---\n";
  assert.equal(readable(bot), "The write is not bound to the tenant.");
  assert.equal(readable("<details><summary>A</summary>1</details>\n<details><summary>B</summary>2</details>"), "• A\n• B");
  assert.equal(readable("## Title\nPlease rename it.\n<details><summary>Logs</summary>x</details>"), "Title\nPlease rename it.");
  assert.equal(readable("## Thanks!"), "Thanks!");
  assert.equal(readable("<!-- only this -->"), "");
});

test("requests follow the API, and an odd answer is an error", async () => {
  const sent: [string, string, unknown][] = [];
  let answer: unknown = {};
  const source = httpPrSource({
    supabaseUrl: "https://x.test",
    getToken: async () => "t",
    fetch: (async (url: string, init: RequestInit) => (sent.push([init.method!, url.replace("https://x.test/functions/v1/projects/octocat/notes-app", ""), init.body && JSON.parse(String(init.body))]), new Response(JSON.stringify(answer)))) as unknown as typeof fetch,
  });
  const was = { title: "A", body: "B" };
  await assert.rejects(source.getText(item, 12), ApiError);
  answer = was;
  await source.getText(item, 12);
  await source.setText(item, 12, { title: "C", body: "B" }, was);
  answer = { draft: true };
  await source.setDraft(item, 12, true);
  await assert.rejects(source.setDraft(item, 12, false), ApiError);
  answer = { url: "u" };
  await source.postComment(item, 12, "Hi");
  answer = { deleted: false };
  await source.editComment(item, 12, "c1", "Hi!");
  await assert.rejects(source.deleteComment(item, 12, "c1"), ApiError);
  answer = { on: true };
  await source.react(item, 12, "c1", "+1", true);
  answer = { locked: true };
  await source.setLocked(item, 12, true);
  answer = { milestone: null };
  assert.equal(await source.setMilestone(item, 12, null), null);
  await assert.rejects(source.setMilestone(item, 12, 3), ApiError);
  await assert.rejects(source.getMilestones(item, 12), ApiError);
  assert.deepEqual(sent.slice(1), [
    ["GET", "/text/12", undefined],
    ["POST", "/text/12", { title: "C", body: "B", was }],
    ["POST", "/draft/12", { draft: true }],
    ["POST", "/draft/12", { draft: false }],
    ["POST", "/comments/12", { body: "Hi" }],
    ["POST", "/comment/12", { comment: "c1", body: "Hi!" }],
    ["POST", "/comment/12", { comment: "c1", delete: true }],
    ["POST", "/reactions/12", { comment: "c1", content: "+1", on: true }],
    ["POST", "/lock/12", { locked: true }],
    ["POST", "/milestones/12", { milestone: null }],
    ["POST", "/milestones/12", { milestone: 3 }],
    ["GET", "/milestones/12", undefined],
  ]);
});

test("the demo takes comments, reactions, a new text and a draft", async () => {
  const demo = createDemo({ delay: 0 });
  const { items } = await demo.list();
  const { owner, repo, number, id } = items[0];
  const before = (await demo.get(id)).threads.length;
  await demo.postComment({ owner, repo }, number, "Done");
  const mine = (await demo.get(id)).threads.at(-1)!;
  await demo.editComment({ owner, repo }, number, mine.id, "Done!");
  await demo.react({ owner, repo }, number, mine.id, "rocket", true);
  await demo.setDraft({ owner, repo }, number, true);
  const now = await demo.get(id);
  assert.deepEqual([now.threads.length, now.threads.at(-1)!.body, now.threads.at(-1)!.reactions, now.draft], [before + 1, "Done!", { rocket: 1 }, true]);
  await demo.deleteComment({ owner, repo }, number, mine.id);
  assert.equal((await demo.get(id)).threads.length, before);
  await demo.setText({ owner, repo }, number, { title: "New", body: "Text" }, await demo.getText({ owner, repo }, number));
  assert.equal((await demo.get(id)).title, "New");
});
