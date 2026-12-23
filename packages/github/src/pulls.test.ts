import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError, GitHubRest } from "./index.ts";

type Reply = { status?: number; json?: unknown; headers?: Record<string, string> };

function fake(reply: (url: URL) => Reply) {
  const urls: string[] = [];
  const sent: { method: string; body: unknown }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    urls.push(url);
    if (init.method !== "GET") sent.push({ method: init.method!, body: JSON.parse(String(init.body)) });
    const r = reply(new URL(url));
    return new Response(JSON.stringify(r.json ?? null), { status: r.status ?? 200, headers: r.headers });
  }) as unknown as typeof fetch;
  return { urls, sent, client: new GitHubRest({ token: "secret-token", fetch: fetcher, retryDelayMs: 0 }) };
}

const pr = { owner: "up", repo: "app", number: 7 };
const item = (n: number) => ({
  repository_url: "https://api.github.com/repos/up/app",
  number: n,
  title: `t${n}`,
  html_url: `https://github.com/up/app/pull/${n}`,
  updated_at: "2026-12-01T00:00:00Z",
});

test("search asks for the user's open public PRs and reads every page", async () => {
  const { urls, client } = fake((url) => {
    const page = Number(url.searchParams.get("page"));
    const items = page === 1 ? Array.from({ length: 100 }, (_, i) => item(i)) : [item(100)];
    return { json: { total_count: 101, items } };
  });
  const found = await client.searchOpenPulls("octo");
  assert.equal(found.pulls.length, 101);
  assert.equal(found.complete, true);
  assert.equal(new URL(urls[0]).searchParams.get("q"), "is:pr is:open is:public author:octo");
  assert.deepEqual(found.pulls[100], {
    owner: "up", repo: "app", number: 100, title: "t100",
    url: "https://github.com/up/app/pull/100", updatedAt: "2026-12-01T00:00:00Z",
  });
});

test("a cut-off or partial search says so", async () => {
  const many = fake(() => ({ json: { total_count: 500, items: Array.from({ length: 100 }, (_, i) => item(i)) } }));
  assert.equal((await many.client.searchOpenPulls("octo", 2)).complete, false);
  assert.equal(many.urls.length, 2);
  const partial = fake(() => ({ json: { total_count: 1, incomplete_results: true, items: [item(1)] } }));
  assert.equal((await partial.client.searchOpenPulls("octo")).complete, false);
});

test("PRs to review come from three searches, without repeats", async () => {
  const { urls, client } = fake((url) => {
    const q = url.searchParams.get("q")!;
    const items = q.includes("review-requested:") ? [item(1), item(2)] : q.includes("reviewed-by:") ? [item(2), item(3)] : [item(1), item(4), item(4)];
    return { json: { total_count: items.length, items: items.map((i) => ({ ...i, user: { login: "ann" } })) } };
  });
  const found = await client.searchReviewPulls("octo");
  assert.deepEqual(found.pulls.map((p) => [p.number, !!p.reviewRequested]).sort(), [[1, true], [2, true], [3, false], [4, false]]);
  assert.equal(found.pulls[0].author, "ann");
  assert.equal(found.complete, true);
  assert.deepEqual(urls.map((u) => new URL(u).searchParams.get("q")), ["review-requested", "reviewed-by", "user"].map(
    (which) => `is:pr is:open is:public archived:false -author:octo ${which}:octo`,
  ));
});

test("having no repositories is not an error, and one cut-off search makes the list partial", async () => {
  const refused = (which: string) =>
    fake((url) => (url.searchParams.get("q")!.includes(` ${which}:`) ? { status: 422, json: { message: "Validation Failed" } } : { json: { total_count: 0, items: [] } })).client;
  assert.deepEqual(await refused("user").searchReviewPulls("octo"), { pulls: [], complete: true });
  await assert.rejects(() => refused("reviewed-by").searchReviewPulls("octo"), GitHubError);
  const partial = fake((url) => ({ json: { total_count: 0, items: [], incomplete_results: url.searchParams.get("q")!.includes("reviewed-by:") } }));
  assert.equal((await partial.client.searchReviewPulls("octo")).complete, false);
});

test("a PR's files are read page by page, up to a limit", async () => {
  const file = { filename: "a.ts", status: "modified", additions: 1, deletions: 0, patch: "@@" };
  const pages = (last: number) => fake((url) => ({
    json: [file],
    headers: last > 1 ? { link: `<https://evil.test/x>; rel="next", <https://evil.test/x?page=${last}>; rel="last"` } : {},
  }));
  const two = pages(2);
  const read = await two.client.listFiles(pr);
  assert.deepEqual([read.files.length, read.truncated], [2, false]);
  assert.deepEqual(read.files[0], { path: "a.ts", status: "modified", additions: 1, deletions: 0, patch: "@@" });
  assert.equal(two.urls[1], "https://api.github.com/repos/up/app/pulls/7/files?per_page=100&page=2");
  const three = await pages(3).client.listFiles(pr);
  assert.deepEqual([three.files.length, three.truncated], [3, false]);
  const many = await pages(9).client.listFiles(pr);
  assert.deepEqual([many.files.length, many.truncated], [3, true]);
  const moved = fake(() => ({ json: [{ ...file, status: "renamed", previous_filename: "old.ts" }] }));
  assert.equal((await moved.client.listFiles(pr)).files[0].from, "old.ts");
});

test("a review names the commit, and is sent once even when GitHub fails", async () => {
  const ok = fake(() => ({ json: { html_url: "https://github.com/up/app/pull/7#r1" } }));
  assert.equal(await ok.client.createReview(pr, { event: "APPROVE", body: "", commitId: "abc" }), "https://github.com/up/app/pull/7#r1");
  assert.deepEqual(ok.sent, [{ method: "POST", body: { event: "APPROVE", commit_id: "abc" } }]);
  assert.equal(ok.urls[0], "https://api.github.com/repos/up/app/pulls/7/reviews");
  const comments = [{ path: "a.ts", line: 4, side: "LEFT" as const, body: "Why?" }];
  await ok.client.createReview(pr, { event: "COMMENT", body: "", commitId: "abc", comments });
  assert.deepEqual(ok.sent[1].body, { event: "COMMENT", commit_id: "abc", body: "", comments });
  const down = fake(() => ({ status: 502 }));
  await assert.rejects(() => down.client.createReview(pr, { event: "COMMENT", body: "hi", commitId: "abc" }), GitHubError);
  assert.equal(down.sent.length, 1);
});

test("PR detail keeps unknown mergeability and a deleted fork apart", async () => {
  const data = {
    title: "t", html_url: "u", updated_at: "2026-12-01T00:00:00Z", state: "open", mergeable: null,
    head: { sha: "abc", ref: "fix/x", repo: { name: "app", owner: { login: "octo" } } },
  };
  const live = await fake(() => ({ json: data })).client.getPull(pr);
  assert.equal(live.mergeable, null);
  const asked = { ...data, requested_reviewers: [{ login: "ann" }], requested_teams: [{ name: "core" }] };
  const { requestedReviewers, requestedTeams } = await fake(() => ({ json: asked })).client.getPull(pr);
  assert.deepEqual([requestedReviewers, requestedTeams], [["ann", "core"], ["core"]]);
  const sorted = await fake(() => ({ json: { ...data, labels: [{ name: "bug", color: "ff0000", id: 1 }], assignees: [{ login: "ann", id: 2 }] } })).client.getPull(pr);
  assert.deepEqual([sorted.labels, sorted.assignees], [[{ name: "bug", color: "ff0000" }], ["ann"]]);
  assert.deepEqual(live.head, { owner: "octo", repo: "app", branch: "fix/x" });
  const closed = { ...data, mergeable: false, state: "closed", head: { sha: "abc", ref: "fix/x", repo: null } };
  const gone = await fake(() => ({ json: closed })).client.getPull(pr);
  assert.equal(gone.head, null);
  assert.equal(gone.branch, "fix/x");
  assert.equal(gone.open, false);
  assert.equal(gone.mergeable, false);
});

test("comments, inline comments and reviews are mapped, and bots are marked", async () => {
  const base = { id: 1, html_url: "u", body: "hi", created_at: "2026-12-01T00:00:00Z", user: { login: "m", type: "User" } };
  const { client } = fake((url) => {
    if (url.pathname.endsWith("/issues/7/comments")) {
      return { json: [{ ...base, user: { login: "ci[bot]", type: "Bot" } }, { ...base, id: 2, user: null }] };
    }
    if (url.pathname.endsWith("/pulls/7/comments")) return { json: [{ ...base, path: "a.ts", line: null, original_line: 4 }] };
    return { json: [{ ...base, state: "APPROVED", commit_id: "abc", body: null, submitted_at: "2026-12-02T00:00:00Z" }, { ...base, state: "PENDING" }] };
  });
  const issue = await client.listIssueComments(pr);
  assert.deepEqual(issue.map((c) => [c.id, c.author, c.isBot]), [["c1", "ci[bot]", true], ["c2", "", false]]);
  const [inline] = await client.listReviewComments(pr);
  assert.equal(inline.path, "a.ts");
  assert.equal(inline.line, 4);
  const reviews = await client.listReviews(pr);
  assert.equal(reviews.length, 1);
  assert.deepEqual(
    [reviews[0].id, reviews[0].commitId, reviews[0].reviewState, reviews[0].body, reviews[0].at],
    ["r1", "abc", "APPROVED", "", "2026-12-02T00:00:00Z"],
  );
});

test("a long list reads the first and the newest pages, only from the API host", async () => {
  const { urls, client } = fake((url) => ({
    json: [{ sha: `p${url.searchParams.get("page")}`, author: null, commit: { committer: { date: "2026-12-01T00:00:00Z" } } }],
    headers: { link: '<https://evil.test/x?per_page=100&page=2>; rel="next", <https://evil.test/x?per_page=100&page=9>; rel="last"' },
  }));
  const commits = await client.listCommits(pr);
  assert.deepEqual(commits.map((c) => c.sha), ["p1", "p7", "p8", "p9"]);
  assert.ok(urls.every((u) => u.startsWith("https://api.github.com/repos/up/app/pulls/7/commits?")));
});

test("checks combine check runs, statuses and workflows awaiting approval", async () => {
  const run = (name: string, status: string, conclusion: string | null, slug = "github-actions") =>
    ({ name, status, conclusion, app: { slug }, html_url: "https://x.test/r" });
  const { client } = fake((url) => {
    if (url.pathname.endsWith("/check-runs")) {
      return { json: { check_runs: [
        run("ok", "completed", "success"), run("skip", "completed", "skipped"), run("bad", "completed", "failure"),
        run("busy", "in_progress", null), run("dco", "completed", "action_required", "dco"), run("gate", "waiting", null),
      ] } };
    }
    if (url.pathname.endsWith("/status")) {
      return { json: { statuses: [
        { context: "legacy", state: "error", target_url: "javascript:alert(1)" },
        { context: "p", state: "pending", target_url: null },
      ] } };
    }
    return { json: { workflow_runs: [
      { name: "CI", status: "completed", conclusion: "action_required", html_url: "https://x.test/w" },
      { name: "done", status: "completed", conclusion: "success", html_url: "https://x.test/d" },
    ] } };
  });
  const checks = await client.listChecks("up", "app", "abc");
  assert.deepEqual(checks.map((c) => `${c.name}:${c.state}`), [
    "ok:passed", "skip:passed", "bad:failed", "busy:running", "dco:failed", "gate:waiting_approval",
    "legacy:failed", "p:running", "CI:waiting_approval",
  ]);
  assert.equal(checks[6].url, "");
});

test("a long list of check runs is read up to 1000, and only as far as it goes", async () => {
  const run = (n: number) => ({ name: `c${n}`, status: "completed", conclusion: "success", html_url: "https://x" });
  const count = async (total: number) => {
    const { urls, client } = fake((url) => {
      if (!url.pathname.endsWith("/check-runs")) return { status: 404 };
      const from = (Number(url.searchParams.get("page")) - 1) * 100;
      return { json: { total_count: total, check_runs: Array.from({ length: Math.min(100, Math.max(0, total - from)) }, (_, i) => run(from + i)) } };
    });
    const names = (await client.listChecks("up", "app", "abc")).map((c) => c.name);
    assert.equal(new Set(names).size, names.length);
    return [names.length, urls.filter((u) => u.includes("/check-runs")).length];
  };
  assert.deepEqual(await count(100), [100, 1]);
  assert.deepEqual(await count(150), [150, 2]);
  assert.deepEqual(await count(1200), [1000, 10]);
});

test("statuses or workflows that may not be read are left out, but rate limits are not", async () => {
  const denied = fake((url) =>
    url.pathname.endsWith("/check-runs") ? { json: { check_runs: [] } } : { status: 403, json: { message: "Resource not accessible" } },
  );
  assert.deepEqual(await denied.client.listChecks("up", "app", "abc"), []);
  const limited = fake((url) =>
    url.pathname.endsWith("/check-runs")
      ? { json: { check_runs: [] } }
      : { status: 403, json: { message: "You have exceeded a secondary rate limit" }, headers: { "retry-after": "30" } },
  );
  await assert.rejects(
    () => limited.client.listChecks("up", "app", "abc"),
    (e: unknown) => e instanceof GitHubError && e.rateLimited && e.retryAfter === 30,
  );
});

test("the hourly limit says how long to wait, and a plain 403 is not a limit", async () => {
  const reset = String(Math.floor(Date.now() / 1000) + 600);
  const { client } = fake(() => ({ status: 403, json: {}, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": reset } }));
  await assert.rejects(
    () => client.getPull(pr),
    (e: unknown) => e instanceof GitHubError && e.rateLimited && e.retryAfter! > 590 && e.retryAfter! <= 600,
  );
  const plain = fake(() => ({ status: 403, json: { message: "Forbidden" } }));
  await assert.rejects(() => plain.client.getPull(pr), (e: unknown) => e instanceof GitHubError && !e.rateLimited);
});
