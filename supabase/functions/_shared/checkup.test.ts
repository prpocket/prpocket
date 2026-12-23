import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { getCheckup } from "./checkup.ts";
import { getPr } from "./inbox.ts";

const PR = "11111111-1111-4111-8111-111111111111";
const file = (path: string) => ({ owner: "up", repo: "app", path, url: `https://github.com/up/app/blob/dev/${path}` });
function world(over: Record<string, unknown> = {}) {
  const github = {
    getPull: async () => ({ open: true, title: "Add x", author: "me", url: "https://github.com/up/app/pull/1", body: "Faster.", baseBranch: "dev", headSha: "s" }),
    listMergedPulls: async () => Array.from({ length: 9 }, () => ({ title: "WEB-1: y", body: "", baseBranch: "dev", isBot: false })),
    findGuides: async () => ({ guide: file("CONTRIBUTING.md"), template: null }),
    getFile: async () => "Use one commit per pull request.",
    listConversations: async () => ({ conversations: [{ comment: "rc1", resolved: false, outdated: false }], complete: true }),
    compare: async () => ({ files: [{ path: "src/a.ts", additions: 40, deletions: 0, status: "modified" }], truncated: false, commits: 2 }),
    listChecks: async () => [],
    listFolder: async () => ["a.ts", "a.test.ts"],
    ...over,
  };
  const row = { id: PR, owner: "up", repo: "app", number: 1 };
  return { now: Date.now, github: async () => github, store: { getRow: async (u: string) => (u === "u" ? row : null) } } as never;
}
const me = { id: "u", login: "Me" };
const statuses = async (over = {}, user = me) => Object.fromEntries((await getCheckup(world(over), user, PR)).items.map((i) => [i.id, i.status]));
const fail = (status: number, limit?: { retryAfter: number }) => async () => { throw new GitHubError("no", status, limit); };

test("problems come first, and only a code change is offered to Claude", async () => {
  const { items } = await getCheckup(world(), me, PR);
  assert.deepEqual(items.map((i) => `${i.status} ${i.id}`), ["warn title", "warn issue", "warn one-commit", "warn conversations", "warn tests", "ok description", "ok base"]);
  assert.deepEqual(items.filter((i) => i.ask).map((i) => i.id), ["tests"]);
  const reviewer = await getCheckup(world(), { id: "u", login: "boss" }, PR);
  assert.ok(reviewer.items.every((i) => !i.ask));
});

test("a failed read costs only what depends on it", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    const got = await statuses({ listMergedPulls: fail(500), listConversations: fail(0), getFile: fail(500), compare: fail(404) });
    assert.deepEqual(got, { title: "unknown", conversations: "unknown", description: "ok" });
  } finally {
    console.error = quiet;
  }
});

test("a rate limit and a refused token stop it, and someone else's or a closed PR is not found", async () => {
  await assert.rejects(statuses({ findGuides: fail(403, { retryAfter: 5 }) }), { rateLimited: true });
  await assert.rejects(statuses({ listConversations: fail(401) }), { status: 401 });
  await assert.rejects(statuses({}, { id: "other", login: "x" }), { code: "not_found" });
  await assert.rejects(statuses({ getPull: async () => ({ open: false }) }), { code: "not_found" });
  await assert.rejects(statuses({ getPull: fail(404) }), { code: "not_found" });
});

test("the detail marks conversations, and still has them when GitHub won't say which are resolved", async () => {
  const comment = { id: "rc1", conversation: "rc1", author: "boss", isBot: false, body: "why?", url: "u", at: "2026-12-20T00:00:00Z" };
  const none = async () => [];
  const detail = async (over = {}) => {
    const deps = world({
      getPull: async () => ({ open: true, title: "t", url: "u", updatedAt: "2026-12-20T00:00:00Z", headSha: "s", branch: "b", head: null, mergeable: true }),
      listIssueComments: none, listReviewComments: async () => [comment], listReviews: none, listCommits: none,
      ...over,
    }) as { store: Record<string, unknown> };
    deps.store.saveFacts = async () => {};
    return getPr(deps as never, me, PR);
  };
  const threads = async (over = {}) => (await detail(over)).threads;
  const labels = [{ name: "bug", color: "ff0000" }];
  const managed = await detail({
    getPull: async () => ({ open: true, title: "t", url: "u", updatedAt: "2026-12-20T00:00:00Z", headSha: "s", branch: "b", head: null, mergeable: true, labels, assignees: ["ann"] }),
    listConversations: async () => ({ conversations: [], complete: true, canTriage: true }),
  });
  assert.deepEqual([managed.labels, managed.assignees, managed.canTriage], [labels, ["ann"], true]);
  assert.deepEqual(await threads(), [{ ...comment, resolved: false, outdated: false }]);
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await threads({ listConversations: fail(0) }), [comment]);
  } finally {
    console.error = quiet;
  }
  await assert.rejects(threads({ listConversations: fail(0, { retryAfter: 5 }) }), { rateLimited: true });
});
