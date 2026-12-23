import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubRest } from "./index.ts";

test("finds open pull requests that really name a ticket, those with it in the title first", async () => {
  const pr = (number: number, title: string, body = "") => ({ number, url: `u${number}`, title, body, author: number === 4 ? null : { login: "ann" } });
  let search = "";
  const fetcher = async (_url: unknown, init: RequestInit) => {
    search = JSON.parse(String(init.body)).variables.search;
    const nodes = [pr(1, "Dark mode", "Part of WEB-12."), pr(2, "WEB-123: other"), pr(3, "web-12 Dark mode"), pr(4, "MYWEB-12: other"), {}, null];
    return new Response(JSON.stringify({ data: { search: { nodes } } }));
  };
  const github = new GitHubRest({ token: "t", retryDelayMs: 0, fetch: fetcher as unknown as typeof fetch });
  const found = await github.findMentions("up", "app", "WEB-12");
  assert.equal(search, 'repo:up/app is:pr is:open "WEB-12"');
  assert.deepEqual(found.map((p) => [p.number, p.inTitle]), [[3, true], [1, false]]);
  await assert.rejects(github.findMentions("up", "app", 'WEB-12" is:closed'), /not a ticket/);
});
