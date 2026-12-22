import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubRest } from "./index.ts";

function client(...answers: unknown[]) {
  const calls: { method: string; path: string; body: any }[] = [];
  const fetch = async (url: unknown, init: RequestInit) => {
    calls.push({ method: init.method!, path: String(url).replace("https://api.github.com", ""), body: init.body && JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(answers[calls.length - 1] ?? []));
  };
  return { calls, github: new GitHubRest({ token: "t", retryDelayMs: 0, fetch: fetch as unknown as typeof globalThis.fetch }) };
}
const page = (names: string[], endCursor: string | null, more: object = {}) => ({
  data: {
    repository: {
      isPrivate: false, viewerPermission: "TRIAGE",
      labels: { nodes: names.map((name) => ({ name, color: "ff0000", description: null })), pageInfo: { hasNextPage: endCursor !== null, endCursor } },
      issueOrPullRequest: { labels: { nodes: [{ name: "bug" }] } },
      ...more,
    },
  },
});

test("every page of labels is read", async () => {
  const { calls, github } = client(page(["a", "bug"], "c1"), page(["z"], null));
  const found = (await github.getLabels("o", "r", 5))!;
  assert.deepEqual([found.all.map((l) => l.name), found.on, found.canTriage], [["a", "bug", "z"], ["bug"], true]);
  assert.deepEqual(calls.map((c) => c.body.variables.after), [null, "c1"]);
});

test("someone outside the team can't triage, and an unknown number is null", async () => {
  assert.equal((await client(page([], null, { viewerPermission: "READ" })).github.getLabels("o", "r", 5))!.canTriage, false);
  assert.equal(await client({ ...page([], null, { issueOrPullRequest: null }), errors: [{ type: "NOT_FOUND" }] }).github.getLabels("o", "r", 5), null);
});

test("labels are added together and removed one by one, and an issue is closed with a reason", async () => {
  const { calls, github } = client();
  const pr = { owner: "o", repo: "r", number: 5 };
  await github.addLabels(pr, ["good first issue", "bug"]);
  await github.removeLabel(pr, "needs: info/more");
  await github.closeIssue(pr, "not_planned");
  assert.deepEqual(calls, [
    { method: "POST", path: "/repos/o/r/issues/5/labels", body: { labels: ["good first issue", "bug"] } },
    { method: "DELETE", path: "/repos/o/r/issues/5/labels/needs%3A%20info%2Fmore", body: undefined },
    { method: "PATCH", path: "/repos/o/r/issues/5", body: { state: "closed", state_reason: "not_planned" } },
  ]);
});
