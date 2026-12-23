import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError, GitHubRest } from "./index.ts";

const pull = (more: Record<string, unknown> = {}, rollup: unknown = { state: "FAILURE", contexts: { checkRunCountsByState: [{ state: "SUCCESS", count: 4 }, { state: "FAILURE", count: 1 }, { state: "QUEUED", count: 0 }], statusContextCountsByState: [{ state: "SUCCESS", count: 1 }] } }) =>
  ({ pullRequest: { state: "OPEN", mergeable: "MERGEABLE", headRefOid: "a", commits: { nodes: [{ commit: { oid: "a", statusCheckRollup: rollup } }] }, ...more } });
const pr = (number: number) => ({ owner: "octocat", repo: "notes-app", number });

function fake(json: unknown) {
  const bodies: { query: string; variables: Record<string, unknown> }[] = [];
  const doFetch = (async (_url: string, init: { body: string }) => (bodies.push(JSON.parse(init.body)), Response.json(json))) as unknown as typeof fetch;
  return { bodies, client: new GitHubRest({ token: "t", fetch: doFetch, retryDelayMs: 0 }) };
}

test("many pull requests take one request, and each answer stays with its own", async () => {
  const { client, bodies } = fake({ data: { p0: pull(), p1: null, p2: pull({ mergeable: "CONFLICTING" }, null), p3: pull({ mergeable: "UNKNOWN" }) }, errors: [{ type: "NOT_FOUND", path: ["p1"] }] });
  assert.deepEqual(await client.glance([pr(1), pr(2), pr(3), pr(4)]), [
    { headSha: "a", conflict: false, checks: "FAILURE|FAILURE:1,SUCCESS:4|SUCCESS:1" },
    null,
    { headSha: "a", conflict: true, checks: "" },
    { headSha: "a", conflict: null, checks: "FAILURE|FAILURE:1,SUCCESS:4|SUCCESS:1" },
  ]);
  assert.equal(bodies.length, 1);
  assert.equal(bodies[0].variables.n3, 4);
  // Names go in as variables, never into the query.
  assert.doesNotMatch(bodies[0].query, /octocat|notes-app/);
});

test("a closed one, one that just moved, and one that GitHub only answered in part count as unknown", async () => {
  const moved = pull({ headRefOid: "b" });
  const { client } = fake({ data: { p0: pull({ state: "MERGED" }), p1: moved, p2: pull({}, null) }, errors: [{ type: "FORBIDDEN", path: ["p2", "pullRequest", "commits"] }] });
  assert.deepEqual(await client.glance([pr(1), pr(2), pr(3)]), [null, null, null]);
});

test("nothing to look at asks nothing, and no answer at all is an error", async () => {
  const none = fake({});
  assert.deepEqual(await none.client.glance([]), []);
  assert.equal(none.bodies.length, 0);
  await assert.rejects(fake({ errors: [{ type: "RATE_LIMITED" }] }).client.glance([pr(1)]), (e: unknown) => e instanceof GitHubError && e.rateLimited);
});
