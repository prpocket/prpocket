import { test } from "node:test";
import assert from "node:assert/strict";
import type { Conversation } from "../../../packages/github/src/conversations.ts";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { type ConversationGitHub, MAX_REPLY, replyToConversation, resolveConversation } from "./conversations.ts";
import { ApiError } from "./errors.ts";
import { type PrRow, route } from "./inbox.ts";

const PR = "11111111-1111-4111-8111-111111111111";
const me = { id: "u", login: "octocat" };
const at = { id: PR, thread: "PRRT_1" };
const code = (c: string, text?: RegExp) => (e: unknown) => e instanceof ApiError && e.code === c && (!text || text.test(e.message));

function world(over: Partial<Conversation> = {}, refuse?: Error) {
  const row = { id: PR, owner: "up", repo: "notes-app", number: 7 } as PrRow;
  const sent: unknown[] = [];
  const write = (...call: unknown[]) => {
    sent.push(call);
    if (refuse) throw refuse;
  };
  const client: ConversationGitHub = {
    getThread: async (pr, thread) => (pr.number === 7 && thread === "PRRT_1" ? { comment: "rc5", resolved: false, outdated: false, canReply: true, canResolve: true, ...over } : null),
    replyToComment: async (_, id, body) => (write("reply", id, body), "https://github.com/up/notes-app/pull/7#r9"),
    setResolved: async (thread, resolved) => write("resolve", thread, resolved),
  };
  let built = 0;
  const store = { getRow: async (u: string, id: string) => (u === "u" && id === PR ? row : null) };
  const github = async () => (built++, client);
  return {
    sent,
    built: () => built,
    reply: (body: unknown, target = at, user = me) => replyToConversation(store, github, user, target, { body }),
    resolve: (resolved: unknown, target = at, user = me) => resolveConversation(store, github, user, target, { resolved }),
  };
}

test("a reply goes to the conversation's first comment", async () => {
  const { reply, sent } = world();
  assert.deepEqual(await reply(" Done. "), { url: "https://github.com/up/notes-app/pull/7#r9" });
  assert.deepEqual(sent, [["reply", "5", "Done."]]);
});

test("a conversation of another pull request, or another user's pull request, is not found", async () => {
  const { reply, resolve, sent, built } = world();
  const other = { id: "other", login: "hubot" };
  await assert.rejects(reply("Hi", at, other), code("not_found"));
  await assert.rejects(resolve(true, at, other), code("not_found"));
  assert.equal(built(), 0);
  for (const thread of ["PRRT_2", "%", "a b", "x".repeat(201)]) {
    await assert.rejects(reply("Hi", { id: PR, thread }), code("not_found"));
    await assert.rejects(resolve(true, { id: PR, thread }), code("not_found"));
  }
  assert.deepEqual(sent, []);
});

test("nothing is sent without words, or where GitHub doesn't allow it", async () => {
  const { reply, resolve, sent } = world({ canReply: false, canResolve: false });
  await assert.rejects(reply("  "), code("invalid_request"));
  await assert.rejects(reply("x".repeat(MAX_REPLY + 1)), code("invalid_request"));
  await assert.rejects(reply("Hi"), code("invalid_request", /locked/));
  await assert.rejects(resolve("yes"), code("invalid_request"));
  await assert.rejects(resolve(true), code("invalid_request", /team/));
  assert.deepEqual(sent, []);
});

test("resolving and opening again, and nothing when it is already so", async () => {
  const { resolve, sent } = world();
  assert.deepEqual(await resolve(true), { resolved: true });
  assert.deepEqual(await resolve(false), { resolved: false });
  assert.deepEqual(sent, [["resolve", "PRRT_1", true]]);
  const settled = world({ resolved: true });
  await settled.resolve(false);
  assert.deepEqual(settled.sent, [["resolve", "PRRT_1", false]]);
});

test("refusals say what to do, and an unclear failure says to look first", async () => {
  for (const act of ["reply", "resolve"] as const) {
    const run = (error: Error) => world({}, error)[act](act === "reply" ? "Hi" : true);
    await assert.rejects(run(new GitHubError("no", 403)), code("setup_incomplete", /must be installed on up\/notes-app.*on GitHub/));
    await assert.rejects(run(new GitHubError("lost", 0)), code("github_error", /before you try again/));
    await assert.rejects(run(new GitHubError("slow", 403, { retryAfter: 5 })), { rateLimited: true });
  }
  await assert.rejects(world({}, new GitHubError("pending review", 422)).reply("Hi"), code("invalid_request", /finish it there/));
});

test("the addresses", () => {
  assert.deepEqual(route("POST", `https://x/functions/v1/prs/${PR}/conversations/PRRT_1/reply`), { name: "reply", ...at });
  assert.deepEqual(route("POST", `https://x/prs/${PR}/conversations/PRRT_1/resolve`), { name: "resolve", ...at });
  assert.throws(() => route("GET", `https://x/prs/${PR}/conversations/PRRT_1/reply`), code("not_found"));
  assert.throws(() => route("POST", `https://x/prs/${PR}/conversations/PRRT_1/delete`), code("not_found"));
});
