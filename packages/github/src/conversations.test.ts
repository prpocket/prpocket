import { test } from "node:test";
import assert from "node:assert/strict";
import { markConversations } from "./conversations.ts";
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

test("every comment of a conversation is marked, also when its first one was deleted", () => {
  const c = (id: string, conversation?: string) => ({ id, author: "a", isBot: false, body: "b", url: "u", at: "t", ...(conversation ? { conversation } : {}) });
  const marked = markConversations(
    [c("rc1", "rc1"), c("rc2", "rc1"), c("rc6", "rc5"), c("rc7", "rc5"), c("rc9", "rc9"), c("c1")],
    [{ comment: "rc1", resolved: true, outdated: true }, { comment: "rc6", resolved: false, outdated: false }],
  );
  assert.deepEqual(marked.map((m) => m.resolved), [true, true, false, false, undefined, undefined]);
  assert.equal("resolved" in marked[5], false);
});
