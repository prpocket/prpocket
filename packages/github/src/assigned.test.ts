import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubRest } from "./index.ts";

function github(answer: unknown) {
  const sent: { query: string; variables: Record<string, string> }[] = [];
  const fetcher = async (_url: unknown, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return Response.json({ data: answer });
  };
  return { sent, client: new GitHubRest({ token: "t", retryDelayMs: 0, fetch: fetcher as unknown as typeof fetch }) };
}
const project = { name: "notes-app", isPrivate: false, owner: { login: "up" } };
const pull = (number: number, login: string | null, more: object = {}) => ({ number, url: `u${number}`, state: "OPEN", author: login && { login }, repository: project, ...more });
const issue = (number: number, more: object = {}) => ({
  number, title: `Issue ${number}`, url: `i${number}`, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-02T00:00:00Z", repository: project,
  labels: { nodes: [{ name: "bug", color: "d73a4a" }] }, closedByPullRequestsReferences: { nodes: [] }, timelineItems: { nodes: [] }, ...more,
});

test("assigned issues come with the open pull requests that close or mention them", async () => {
  const elsewhere = { name: "other", owner: { login: "up" } };
  const { sent, client } = github({
    search: {
      issueCount: 40,
      nodes: [
        issue(1, {
          closedByPullRequestsReferences: { nodes: [pull(5, "hubot"), pull(6, "hubot", { state: "MERGED" }), null] },
          timelineItems: { nodes: [{ source: pull(7, "octocat") }, { source: pull(8, null) }, { source: pull(9, "octocat", { state: "CLOSED" }) }, { source: pull(3, "octocat", { repository: elsewhere }) }, { source: {} }, {}] },
        }),
        issue(2, { repository: { ...project, isPrivate: true } }),
        {},
      ],
    },
  });
  const { issues, more } = await client.listAssigned("octocat");
  assert.match(sent[0].variables.search, /^is:issue is:open is:public archived:false assignee:octocat /);
  assert.equal(more, true);
  assert.deepEqual(issues.map((i) => [i.owner, i.repo, i.number, i.labels[0].name]), [["up", "notes-app", 1, "bug"]]);
  assert.deepEqual([issues[0].closing, issues[0].mentioning], [
    [{ number: 5, url: "u5", author: "hubot" }],
    [{ number: 7, url: "u7", author: "octocat" }, { number: 8, url: "u8", author: "ghost" }],
  ]);
});

test("the pull requests of several tickets are found in one request", async () => {
  const mention = (number: number, title: string, body = "") => ({ number, url: `u${number}`, title, body, author: { login: "ann" } });
  const { sent, client } = github({ t0: { nodes: [mention(1, "Dark mode", "Part of WEB-12"), mention(2, "WEB-123: other"), mention(3, "WEB-12: Dark mode")] }, t1: { nodes: [] } });
  const app = { owner: "up", repo: "app" };
  const found = await client.findManyMentions([{ ...app, key: "WEB-12" }, { ...app, key: "WEB-4" }]);
  assert.deepEqual(sent.map((s) => s.variables), [{ s0: 'repo:up/app is:pr is:open "WEB-12"', s1: 'repo:up/app is:pr is:open "WEB-4"' }]);
  assert.deepEqual(found.map((list) => list.map((p) => p.number)), [[3, 1], []]);
  assert.deepEqual(await client.findManyMentions([]), []);
  await assert.rejects(client.findManyMentions([{ ...app, key: 'WEB-12" is:closed' }]), /not a ticket/);
  assert.equal(sent.length, 1);
});
