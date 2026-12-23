import { test } from "node:test";
import assert from "node:assert/strict";
import { BOARD_QUERY } from "./board.ts";
import { GitHubError, GitHubRest } from "./index.ts";

function fake(...replies: { status?: number; json: unknown; headers?: Record<string, string> }[]) {
  const bodies: any[] = [];
  const fetcher = (async (_url: string, init: { body?: string }) => {
    bodies.push(init.body && JSON.parse(init.body));
    const r = replies[Math.min(bodies.length, replies.length) - 1];
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200, headers: r.headers });
  }) as unknown as typeof fetch;
  return { bodies, client: new GitHubRest({ token: "t", fetch: fetcher, retryDelayMs: 0 }) };
}

const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}T00:00:00Z`;
const review = (state: string, on: number, login = "boss", more = {}) =>
  ({ state, submittedAt: day(on), authorAssociation: "MEMBER", author: { __typename: "User", login }, ...more });
const pull = (more: { pushed?: number; checks?: string | null; reviews?: unknown[] } & Record<string, unknown> = {}) => {
  const { pushed = 5, checks = "SUCCESS", reviews = [], ...rest } = more;
  return {
    number: 1, title: "T", url: "https://github.com/o/r/pull/1", isDraft: false, createdAt: day(1), updatedAt: day(9), mergeable: "MERGEABLE", authorAssociation: "CONTRIBUTOR",
    additions: 3, deletions: 1, changedFiles: 2, totalCommentsCount: 4, author: { __typename: "User", login: "ann" }, reviews: { nodes: reviews },
    commits: { nodes: [{ commit: { committedDate: day(pushed), statusCheckRollup: checks && { state: checks } } }] }, labels: { nodes: [{ name: "bug", color: "ff0000" }] }, ...rest,
  };
};
const repository = (pulls: unknown[], more = {}) => ({
  json: { data: { repository: {
    name: "r", url: "https://github.com/o/r", isPrivate: false, owner: { login: "o" }, allIssues: { totalCount: 1 },
    pullRequests: { totalCount: pulls.length, pageInfo: { hasNextPage: false, endCursor: null }, nodes: pulls },
    issues: { totalCount: 1, pageInfo: { hasNextPage: true, endCursor: "i1" }, nodes: [{ number: 9, title: "I", url: "https://github.com/o/r/issues/9", createdAt: day(2), author: null, comments: { totalCount: 0 }, assignees: { totalCount: 1 }, labels: null }] },
    ...more,
  } } },
});

async function stage(more: Parameters<typeof pull>[0]) {
  const board = await fake(repository([pull(more)])).client.getBoard("o", "r");
  const [{ stage: at, why, since }] = board!.pulls;
  return [at, why, Number(since.slice(8, 10))];
}

test("each pull request waits for the right people, since the right day", async () => {
  assert.deepEqual(await stage({}), ["review", "No review yet", 5]);
  assert.deepEqual(await stage({ isDraft: true, checks: "FAILURE" }), ["draft", "Not finished yet", 5]);
  assert.deepEqual(await stage({ mergeable: "CONFLICTING", reviews: [review("APPROVED", 6)] }), ["author", "Has a merge conflict", 5]);
  assert.deepEqual(await stage({ checks: "FAILURE" }), ["author", "Checks are failing", 5]);
  assert.deepEqual(await stage({ checks: null, mergeable: "UNKNOWN" }), ["review", "No review yet", 5]);
  assert.deepEqual(await stage({ reviews: [review("CHANGES_REQUESTED", 6)] }), ["author", "Changes were requested", 6]);
  assert.deepEqual(await stage({ pushed: 7, reviews: [review("CHANGES_REQUESTED", 6)] }), ["review", "New commits since changes were requested", 7]);
  assert.deepEqual(await stage({ reviews: [review("CHANGES_REQUESTED", 6), review("COMMENTED", 8)] }), ["author", "Changes were requested", 6]);
  assert.deepEqual(await stage({ reviews: [review("CHANGES_REQUESTED", 6), review("APPROVED", 8)] }), ["merge", "Approved", 8]);
  assert.deepEqual(await stage({ reviews: [review("CHANGES_REQUESTED", 6, "eve"), review("APPROVED", 8)] }), ["author", "Changes were requested", 6]);
  assert.deepEqual(await stage({ checks: "PENDING", reviews: [review("APPROVED", 6)] }), ["merge", "Approved, checks still running", 6]);
  assert.deepEqual(await stage({ pushed: 7, reviews: [review("APPROVED", 6)] }), ["review", "New commits since it was approved", 7]);
  assert.deepEqual(await stage({ reviews: [review("COMMENTED", 6)] }), ["author", "Has review comments to answer", 6]);
});

test("reviews by bots, visitors and the author don't count", async () => {
  const bot = review("CHANGES_REQUESTED", 6, "rabbit", { author: { __typename: "Bot", login: "rabbit" } });
  const visitor = review("APPROVED", 6, "stranger", { authorAssociation: "NONE" });
  assert.deepEqual(await stage({ reviews: [bot, visitor, review("COMMENTED", 6, "ann")] }), ["review", "No review yet", 5]);
});

test("a board carries what the list shows, page by page, and never asks for the field GitHub is slow with", async () => {
  const { client, bodies } = fake(
    repository([pull({ author: { __typename: "Bot", login: "dependabot" }, authorAssociation: "FIRST_TIME_CONTRIBUTOR" }), null], {
      pullRequests: { totalCount: 41, pageInfo: { hasNextPage: true, endCursor: "c1" }, nodes: [pull({ authorAssociation: "FIRST_TIME_CONTRIBUTOR" }), null] },
    }),
    repository([]),
    repository([]),
  );
  const board = (await client.getBoard("O", "R"))!;
  assert.deepEqual([board.owner, board.repo, board.totalPulls, board.totalIssues, board.next], ["o", "r", 41, 1, "c1"]);
  const [first] = board.pulls;
  assert.deepEqual([first.firstTime, first.isBot, first.files, first.comments, first.labels], [true, false, 2, 4, [{ name: "bug", color: "ff0000" }]]);
  assert.deepEqual(board.issues[0], { number: 9, title: "I", url: "https://github.com/o/r/issues/9", author: "ghost", createdAt: day(2), comments: 0, assigned: true, hasPull: false, labels: [] });
  const second = (await client.getBoard("o", "r", "c1"))!;
  assert.equal(board.nextIssues, "i1");
  assert.deepEqual([second.issues, second.next, second.nextIssues], [[], undefined, undefined]);
  assert.deepEqual(bodies.map((b) => [b.variables.after, "filter" in b.variables]), [[null, false], [null, true], ["c1", false]], "issues only with the first page");
  assert.ok(!BOARD_QUERY.includes("reviewDecision"));
});

test("a missing project is null, and other failures are errors", async () => {
  const failed = (type: string) => fake({ json: { data: { repository: null }, errors: [{ type, message: "no" }] } }).client;
  assert.equal(await failed("NOT_FOUND").getBoard("o", "r"), null);
  await assert.rejects(failed("RATE_LIMITED").getBoard("o", "r"), (e: unknown) => e instanceof GitHubError && e.rateLimited);
});

test("projects are counted in one request, without those that are gone", async () => {
  const { client, bodies } = fake({
    json: { data: { p0: { name: "r", owner: { login: "o" }, pullRequests: { totalCount: 3 }, issues: { totalCount: 5 } }, p1: null }, errors: [{ type: "NOT_FOUND" }] },
  });
  assert.deepEqual(await client.countOpen([{ owner: "o", repo: "r" }, { owner: "x", repo: 'gone") { id }' }]), [{ owner: "o", repo: "r", openPulls: 3, openIssues: 5 }]);
  assert.ok(!bodies[0].query.includes("gone"), "names are variables, never part of the query");
  assert.deepEqual((await client.countOpen([{ owner: "old", repo: "name" }])).map((c) => c.owner), ["old"], "a renamed project is still found by the name it was asked for");
  assert.deepEqual(await client.countOpen([]), []);
  assert.equal(bodies.length, 2);
});

test("own projects leave out forks and archived ones", async () => {
  const repo = (name: string, more = {}) => ({ name, owner: { login: "me" }, fork: false, archived: false, private: false, ...more });
  const { client } = fake({ json: [repo("a"), repo("b", { fork: true }), repo("c", { archived: true })] });
  assert.deepEqual(await client.listOwnProjects("me"), [{ owner: "me", repo: "a" }]);
});

test("issues come in pages, and the filter goes to GitHub", async () => {
  const sent: any[] = [];
  const issue = { number: 9, title: "I", url: "u", createdAt: "2026-12-01T00:00:00Z", author: null, comments: { totalCount: 2 }, assignees: { totalCount: 0 }, labels: null, closedByPullRequestsReferences: { totalCount: 1 } };
  const github = new GitHubRest({
    token: "t",
    fetch: (async (_url: unknown, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)).variables);
      return Response.json({ data: { repository: { isPrivate: false, issues: { totalCount: 70, pageInfo: { hasNextPage: sent.length === 1, endCursor: "c2" }, nodes: [issue] } } } });
    }) as unknown as typeof fetch,
  });
  const page = (await github.listIssues("o", "r", null, "free"))!;
  assert.deepEqual([page.total, page.next, page.issues[0].hasPull, page.issues[0].assigned], [70, "c2", true, false]);
  assert.equal((await github.listIssues("o", "r", "c2", "starter"))!.next, undefined);
  assert.deepEqual(sent[0], { owner: "o", repo: "r", after: null, filter: { assignee: null } });
  assert.ok(sent[1].filter.labels.includes("good first issue"));
});
