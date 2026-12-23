import { test } from "node:test";
import assert from "node:assert/strict";
import { mergedSearch } from "./changes.ts";
import { GitHubError, GitHubRest } from "./index.ts";

function fake(json: unknown) {
  const bodies: any[] = [];
  const fetcher = (async (_url: string, init: { body: string }) => (bodies.push(JSON.parse(init.body)), Response.json(json))) as unknown as typeof fetch;
  return { bodies, client: new GitHubRest({ token: "t", fetch: fetcher, retryDelayMs: 0 }) };
}
const repository = (more = {}) => ({ data: { repository: { name: "notes-app", isPrivate: false, owner: { login: "octocat" }, defaultBranchRef: { name: "main" }, latestRelease: null, ...more } } });

test("the latest release, or none", async () => {
  const latestRelease = { tagName: "v1.4", url: "u", publishedAt: "2026-12-10T12:00:00Z", tagCommit: { oid: "r", committedDate: "2026-12-10T09:00:00Z" } };
  assert.deepEqual((await fake(repository({ latestRelease })).client.getReleaseBase("octocat", "notes-app"))?.release, {
    tag: "v1.4", url: "u", publishedAt: "2026-12-10T12:00:00Z", commit: { sha: "r", date: "2026-12-10T09:00:00Z" },
  });
  assert.deepEqual(await fake(repository()).client.getReleaseBase("octocat", "notes-app"), { owner: "octocat", repo: "notes-app", isPrivate: false, branch: "main" });
  assert.equal(await fake({ data: { repository: null }, errors: [{ type: "NOT_FOUND" }] }).client.getReleaseBase("o", "r"), null);
});

test("merged pull requests, and a branch name that can't leave its quotes", async () => {
  const node = { number: 3, title: "T", url: "u", mergedAt: "2026-12-11T00:00:00Z", mergeCommit: null, author: null, labels: { nodes: [{ name: "bug" }] } };
  const { client, bodies } = fake({ data: { search: { issueCount: 140, nodes: [node, {}, null] } } });
  assert.deepEqual(await client.listMerged("octocat", "notes-app", "main", "2026-12-10T09:00:00Z"), {
    total: 140, pulls: [{ number: 3, title: "T", url: "u", author: "ghost", isBot: false, mergedAt: "2026-12-11T00:00:00Z", labels: ["bug"] }],
  });
  assert.equal(bodies[0].variables.search, 'repo:octocat/notes-app is:pr is:merged base:"main" merged:>=2026-12-10T09:00:00Z sort:created-desc');
  assert.ok(mergedSearch("o", "r", 'a" repo:x/y "', "s").includes('base:"a? repo:x/y ?"'));
  await assert.rejects(fake({ data: null, errors: [{ type: "RATE_LIMITED", message: "slow down" }] }).client.listMerged("o", "r", "main", "s"), (e: unknown) => e instanceof GitHubError && e.rateLimited);
});
