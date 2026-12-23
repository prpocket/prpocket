import { test } from "node:test";
import assert from "node:assert/strict";
import { type Conversation, markConversations } from "./conversations.ts";
import { GitHubError, GitHubRest } from "./index.ts";

const pr = { owner: "up", repo: "app", number: 7 };
function fake(...replies: { status?: number; json: unknown; headers?: Record<string, string> }[]) {
  const bodies: any[] = [];
  const fetcher = (async (url: string, init: { body: string }) => {
    assert.equal(url, "https://api.github.com/graphql");
    bodies.push(JSON.parse(init.body));
    const r = replies[Math.min(bodies.length, replies.length) - 1];
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: r.headers });
  }) as unknown as typeof fetch;
  return { bodies, client: new GitHubRest({ token: "t", fetch: fetcher, retryDelayMs: 0 }) };
}
const node = (id: number, isResolved: boolean, state = "SUBMITTED") =>
  ({ isResolved, isOutdated: false, comments: { nodes: [{ databaseId: null, fullDatabaseId: String(id), state }] } });
const page = (nodes: unknown[], endCursor: string | null = null) =>
  ({ json: { data: { repository: { pullRequest: { reviewThreads: { pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes } } } } } });

test("conversations are read page by page, up to a limit, without the user's drafts", async () => {
  const { bodies, client } = fake(page([node(1, true)], "c1"), page([node(2, false), node(3, false, "PENDING")]));
  const read = await client.listConversations(pr);
  assert.deepEqual(read.conversations.map((c) => [c.comment, c.resolved]), [["rc1", true], ["rc2", false]]);
  assert.equal(read.complete, true);
  assert.equal(read.canTriage, false);
  assert.deepEqual(bodies.map((b) => b.variables.after), [null, "c1"]);
  assert.equal((await fake(page([node(1, true)], "c")).client.listConversations(pr, 2)).complete, false);
});

test("a failure inside a 200 is an error, a limit says how long to wait, and a brief failure is retried", async () => {
  const failed = (type: string, headers = {}) => fake({ json: { data: { repository: null }, errors: [{ type, message: "no" }] }, headers }).client.listConversations(pr);
  await assert.rejects(failed("FORBIDDEN"), (e: unknown) => e instanceof GitHubError && !e.rateLimited);
  await assert.rejects(failed("RATE_LIMITED", { "retry-after": "9" }), (e: unknown) => e instanceof GitHubError && e.rateLimited && e.retryAfter === 9);
  assert.equal((await fake({ status: 502, json: {} }, page([])).client.listConversations(pr)).complete, true);
});

test("what the user may do comes with each conversation, and reaches its comments", async () => {
  const more = { id: "T1", viewerCanReply: true, viewerCanResolve: false, viewerCanUnresolve: true };
  const { conversations } = await fake(page([{ ...node(1, true), ...more }, { ...node(2, false), ...more, id: "T2" }])).client.listConversations(pr);
  assert.deepEqual(conversations.map((c) => [c.thread, c.canReply, c.canResolve]), [["T1", true, true], ["T2", true, false]]);
  const [marked] = markConversations([{ id: "rc1", conversation: "rc1", author: "a", isBot: false, body: "b", url: "u", at: "t" }], conversations);
  assert.deepEqual([marked.thread, marked.canReply, marked.canResolve, "comment" in marked], ["T1", true, true, false]);
});

test("a conversation is only found on its own pull request", async () => {
  const thread = (pullRequest: string) => ({ ...node(5, false), id: "T1", viewerCanReply: true, pullRequest: { id: pullRequest } });
  const get = (json: unknown) => fake({ json }).client.getThread(pr, "T1");
  const repository = { pullRequest: { id: "P7" } };
  assert.equal((await get({ data: { repository, node: thread("P7") } }) as Conversation).comment, "rc5");
  assert.equal(await get({ data: { repository, node: thread("P8") } }), null);
  assert.equal(await get({ data: { repository: { pullRequest: null }, node: thread("P8") }, errors: [{ type: "NOT_FOUND" }] }), null);
  assert.equal(await get({ data: { repository, node: {} } }), null);
  await assert.rejects(get({ data: null, errors: [{ type: "RATE_LIMITED" }] }), { rateLimited: true });
});

test("resolving is sent once, and a refusal can be told from an unclear failure", async () => {
  const ok = fake({ json: { data: { resolveReviewThread: { clientMutationId: null } } } });
  await ok.client.setResolved("T1", true);
  assert.match(ok.bodies[0].query, /\bresolveReviewThread/);
  assert.deepEqual(ok.bodies[0].variables, { thread: "T1" });
  const undo = fake({ json: { data: {} } });
  await undo.client.setResolved("T1", false);
  assert.match(undo.bodies[0].query, /unresolveReviewThread/);
  await assert.rejects(fake({ json: { data: { resolveReviewThread: null }, errors: [{ type: "FORBIDDEN", message: "no" }] } }).client.setResolved("T1", true), { status: 403 });
  const down = fake({ status: 502, json: {} });
  await assert.rejects(down.client.setResolved("T1", true), { status: 502 });
  assert.equal(down.bodies.length, 1);
});

test("every comment of a conversation is marked, also when its first one was deleted", () => {
  const c = (id: string, conversation?: string) => ({ id, author: "a", isBot: false, body: "b", url: "u", at: "t", ...(conversation ? { conversation } : {}) });
  const marked = markConversations(
    [c("rc1", "rc1"), c("rc2", "rc1"), c("rc6", "rc5"), c("rc7", "rc5"), c("rc9", "rc9"), c("c1")],
    [{ comment: "rc1", resolved: true, outdated: true }, { comment: "rc6", resolved: false, outdated: false }],
  );
  assert.deepEqual(marked.map((m) => m.resolved), [true, true, false, false, undefined, undefined]);
  assert.equal("resolved" in marked[5], false);
});
