import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError, GitHubRest } from "./index.ts";

const client = (json: unknown) => new GitHubRest({ token: "t", retryDelayMs: 0, fetch: (async () => new Response(JSON.stringify(json))) as unknown as typeof fetch });
const issue = {
  number: 12, title: "Dark mode", url: "https://github.com/o/r/issues/12", state: "OPEN", body: "Please", createdAt: "2026-12-01T00:00:00Z", author: null,
  labels: { nodes: [{ name: "bug", color: "ff0000" }] }, assignees: { nodes: [{ login: "ann" }] },
  closedByPullRequestsReferences: { nodes: [{ number: 13, url: "u13", state: "OPEN", author: { login: "eve" } }, { number: 9, url: "u9", state: "CLOSED", author: null }, null] },
  comments: { totalCount: 40, nodes: [{ author: { __typename: "Bot", login: "stale" }, body: "Still there?", createdAt: "2026-12-02T00:00:00Z", url: "c1" }] },
};
const answer = (more: object = {}) => ({ data: { repository: { name: "r", isPrivate: false, owner: { login: "o" }, defaultBranchRef: { name: "dev" }, issue: { ...issue, ...more } } } });

test("an issue comes with its discussion and with the open pull requests that solve it", async () => {
  const found = (await client(answer()).getIssue("o", "r", 12))!;
  assert.deepEqual([found.author, found.open, found.assignees, found.defaultBranch, found.totalComments], ["ghost", true, ["ann"], "dev", 40]);
  assert.deepEqual([found.canTriage, found.canClose], [false, false]);
  assert.equal((await client(answer({ viewerDidAuthor: true })).getIssue("o", "r", 12))!.canClose, true);
  assert.deepEqual(found.pulls, [{ number: 13, url: "u13", author: "eve" }]);
  assert.deepEqual(found.comments.map((c) => [c.author, c.isBot, c.body]), [["stale", true, "Still there?"]]);
  assert.equal((await client(answer({ state: "CLOSED" })).getIssue("o", "r", 12))!.open, false);
});

test("a missing issue is null, and other failures are errors", async () => {
  const failed = (type: string) => client({ data: { repository: { issue: null } }, errors: [{ type, message: "no" }] }).getIssue("o", "r", 1);
  assert.equal(await failed("NOT_FOUND"), null);
  await assert.rejects(failed("FORBIDDEN"), GitHubError);
});
