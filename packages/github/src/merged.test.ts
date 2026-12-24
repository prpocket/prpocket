import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubRest } from "./index.ts";

function github(search: unknown) {
  const sent: { variables: Record<string, string> }[] = [];
  const fetcher = async (_url: unknown, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return Response.json({ data: { search } });
  };
  return { sent, client: new GitHubRest({ token: "t", retryDelayMs: 0, fetch: fetcher as unknown as typeof fetch }) };
}
const pull = (number: number, mergedAt: string, isPrivate = false) => ({ number, title: `Pull ${number}`, url: `u${number}`, mergedAt, repository: { name: "notes-app", isPrivate, owner: { login: "up" } } });

test("what was merged lately comes newest first, without private projects", async () => {
  const { sent, client } = github({ issueCount: 120, nodes: [pull(1, "2026-12-02T00:00:00Z"), pull(2, "2026-12-20T00:00:00Z"), pull(3, "2026-12-21T00:00:00Z", true), null, {}] });
  const { pulls, total } = await client.listMergedLately("octocat", "2026-11-24");
  assert.equal(sent[0].variables.search, "is:pr is:merged is:public author:octocat merged:>=2026-11-24 sort:updated-desc");
  assert.deepEqual(pulls.map((p) => p.number), [2, 1]);
  assert.deepEqual(pulls[0], { owner: "up", repo: "notes-app", number: 2, title: "Pull 2", url: "u2", mergedAt: "2026-12-20T00:00:00Z" });
  assert.equal(total, 119);
});

test("only a GitHub name and a day become part of the search", async () => {
  const { sent, client } = github({ issueCount: 0, nodes: [] });
  for (const [login, since] of [["octocat is:private", "2026-11-24"], ["", "2026-11-24"], ["octocat", "2026-11-24 author:x"]]) await assert.rejects(client.listMergedLately(login, since), /not a GitHub name/);
  assert.equal(sent.length, 0);
});
