import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError, GitHubRest } from "./index.ts";

interface Call { url: string; method: string; headers: Record<string, string>; body: unknown }

function fake(reply: (call: Call) => { status?: number; json?: unknown; headers?: Record<string, string> }) {
  const calls: Call[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    const call: Call = {
      url,
      method: init.method ?? "GET",
      headers: init.headers as Record<string, string>,
      body: init.body ? JSON.parse(init.body as string) : undefined,
    };
    calls.push(call);
    const r = reply(call);
    const status = r.status ?? 200;
    return new Response(r.json === undefined ? null : JSON.stringify(r.json), { status, headers: r.headers });
  }) as unknown as typeof fetch;
  return { calls, client: new GitHubRest({ token: "secret-token", fetch: fetcher, retryDelayMs: 0 }) };
}

const head = { owner: "me", repo: "app", branch: "prpocket/fix-1" };

test("a read is tried again after a brief failure, and gives up after three", async () => {
  let n = 0;
  const brief = fake(() => (++n < 3 ? { status: 503 } : { json: { default_branch: "main" } }));
  assert.equal(await brief.client.getDefaultBranch("me", "app"), "main");
  assert.equal(brief.calls.length, 3);

  const down = fake(() => ({ status: 503 }));
  await assert.rejects(() => down.client.getDefaultBranch("me", "app"), (e: unknown) => e instanceof GitHubError && e.status === 503);
  assert.equal(down.calls.length, 3);
});

test("staged work becomes one commit by the user, keeping merged-in parents", async () => {
  const commits: Record<string, unknown> = {
    c3: { tree: { sha: "t3" }, parents: [{ sha: "c2" }], message: "Fix test\n\nCo-authored-by: Claude <x>" },
    c2: { tree: { sha: "t2" }, parents: [{ sha: "base" }, { sha: "dev9" }], message: "Merge dev" },
    base: { tree: { sha: "t0" }, parents: [], message: "Mine" },
  };
  const { calls, client } = fake((c) => c.method === "POST" ? { status: 201, json: { sha: "own" } } : { json: commits[c.url.split("/").pop()!] });
  assert.equal(await client.commitAsUser(head, "base", "c3"), "own");
  const made = calls.filter((c) => c.method === "POST");
  assert.equal(made.length, 1, "no branch is moved");
  assert.deepEqual(made[0].body, { message: "Merge dev\n\n- Fix test", tree: "t3", parents: ["base", "dev9"] });
  await assert.rejects(() => client.commitAsUser(head, "elsewhere", "c3"), /doesn't build on/);
});

const A = "a".repeat(40);
const B = "b".repeat(40);
const pr = { owner: "me", repo: "app", branch: "fix/x" };
const replacing = (graphql: { status?: number; json?: unknown }, now = A, main = "main") =>
  fake((c) => c.method === "POST" ? graphql : { json: c.url.includes("/git/ref/") ? { object: { sha: now } } : { default_branch: main, node_id: "R1" } });
const writes = (calls: Call[]) => calls.filter((c) => c.method !== "GET");

test("replacing a branch names the commit it expects, and asks once", async () => {
  const { calls, client } = replacing({ json: { data: { updateRefs: { clientMutationId: null } } } });
  await client.replaceBranch(pr, A, B);
  const [sent] = writes(calls);
  assert.equal(writes(calls).length, 1);
  assert.equal(sent.url, "https://api.github.com/graphql");
  const { query, variables } = sent.body as { query: string; variables: unknown };
  assert.match(query, /beforeOid: \$from, afterOid: \$to, force: true/);
  assert.match(query, /\$from: GitObjectID!/);
  assert.deepEqual(variables, { repo: "R1", name: "refs/heads/fix/x", from: A, to: B });
});

test("replacing is refused on the default branch, and without two full commit ids", async () => {
  const main = replacing({ json: {} }, A, "fix/x");
  await assert.rejects(() => main.client.replaceBranch(pr, A, B), /default branch/);
  assert.equal(writes(main.calls).length, 0);
  for (const [from, to] of [["", B], [undefined, B], ["abc", B], ["0".repeat(40), B], [A, "0".repeat(40)]]) {
    const bad = replacing({ json: {} });
    await assert.rejects(() => bad.client.replaceBranch(pr, from as string, to as string), /full commit ids/);
    assert.equal(bad.calls.length, 0);
  }
});

test("a failed replacement is never repeated, and the branch tells what happened", async () => {
  const status = (n: number) => (e: unknown) => e instanceof GitHubError && e.status === n;
  const no = (type: string) => ({ json: { data: { updateRefs: null }, errors: [{ type, message: "no" }] } });
  const cases: [ReturnType<typeof replacing>, number][] = [
    [replacing(no("UNPROCESSABLE"), "c".repeat(40)), 409],
    [replacing(no("UNPROCESSABLE")), 200],
    [replacing(no("FORBIDDEN")), 403],
    [replacing({ status: 503 }), 503],
    [replacing({ json: { data: null } }), 200],
  ];
  for (const [{ calls, client }, expected] of cases) {
    await assert.rejects(() => client.replaceBranch(pr, A, B), status(expected));
    assert.equal(writes(calls).length, 1);
  }
  await assert.rejects(() => replacing(no("RATE_LIMITED")).client.replaceBranch(pr, A, B), (e: unknown) => e instanceof GitHubError && e.rateLimited);
  const lost = replacing({ status: 502 }, B);
  await lost.client.replaceBranch(pr, A, B);
  assert.equal(writes(lost.calls).length, 1, "it had worked; only the answer was lost");
});

test("a new commit with other files or parents than asked for is not used", async () => {
  const make = (tree: string, parents: string[]) =>
    fake(() => ({ json: { sha: "n", tree: { sha: tree }, parents: parents.map((sha) => ({ sha })) } })).client.commitTree(pr, { tree: "t", parents: ["p"], message: "m" });
  assert.equal(await make("t", ["p"]), "n");
  await assert.rejects(() => make("other", ["p"]), /not the one/);
  await assert.rejects(() => make("t", ["q"]), /not the one/);
  await assert.rejects(() => make("t", ["p", "q"]), /not the one/);
});

test("a branch's own commits are only given when GitHub lists them all", async () => {
  const item = { sha: "c", parents: [{ sha: "b" }], author: null, commit: { message: "m", tree: { sha: "t" }, author: { email: "e" } } };
  const read = (total: number) =>
    fake(() => ({ json: { commits: [item], total_commits: total, ahead_by: total, merge_base_commit: { sha: "b" } } })).client.branchCommits(pr, "dev", "c");
  assert.deepEqual(await read(1), { mergeBase: "b", commits: [{ sha: "c", tree: "t", parents: ["b"], message: "m", login: null, email: "e" }] });
  assert.equal(await read(2), null);
  assert.equal(await fake(() => ({ status: 404 })).client.branchCommits(pr, "dev", "c"), null);
});

test("a branch is deleted only while it is at the expected commit", async () => {
  const at = (sha: string) => fake((c) => c.method === "GET" ? { json: { object: { sha } } } : { status: 204 });
  const same = at(A);
  assert.equal(await same.client.deleteBranch(head, A), true);
  assert.equal(writes(same.calls)[0].url, "https://api.github.com/repos/me/app/git/refs/heads/prpocket/fix-1");
  const moved = at(B);
  assert.equal(await moved.client.deleteBranch(head, A), false);
  assert.equal(writes(moved.calls).length, 0);
});

test("an answer that breaks off counts as no answer", async () => {
  const cut = async () => new Response(new ReadableStream({ start: (c) => c.error(new Error("aborted")) }));
  const client = new GitHubRest({ token: "t", fetch: cut as unknown as typeof fetch, retryDelayMs: 0 });
  await assert.rejects(() => client.postComment({ owner: "up", repo: "app", number: 1 }, "hi"), (e: unknown) => e instanceof GitHubError && e.status === 0);
});

test("a fork is found also when the project has a new name, and a copy of something else is not one", async () => {
  const world = (parent: string) => fake(({ url }) => ({ json: url.endsWith("/me/app") ? { name: "app", owner: { login: "me" }, parent: { full_name: parent } } : { full_name: "new/app" } }));
  const mine = { owner: "me", repo: "app" };
  const known = world("Up/app");
  assert.deepEqual(await known.client.findFork({ owner: "up", repo: "app" }, "me"), mine);
  assert.equal(known.calls.length, 1);
  assert.deepEqual(await world("new/app").client.findFork({ owner: "up", repo: "app" }, "me"), mine);
  assert.equal(await world("other/app").client.findFork({ owner: "up", repo: "app" }, "me"), null);
});

test("a read with no answer gets one more try", async () => {
  const silent = fake(() => { throw new GitHubError("GitHub did not answer", 0); });
  await assert.rejects(() => silent.client.getDefaultBranch("me", "app"), /did not answer/);
  assert.equal(silent.calls.length, 2);
});

test("writes, refusals and rate limits are never repeated", async () => {
  const write = fake(() => ({ status: 503 }));
  await assert.rejects(() => write.client.mergeInto(head, "abc", "Merge"));
  assert.equal(write.calls.length, 1);
  for (const status of [401, 403, 429]) {
    const read = fake(() => ({ status }));
    await assert.rejects(() => read.client.getDefaultBranch("me", "app"));
    assert.equal(read.calls.length, 1);
  }
});

test("an empty token is rejected", () => {
  assert.throws(() => new GitHubRest({ token: "  " }), /token is required/);
});

test("requests carry the token and GitHub headers", async () => {
  const { calls, client } = fake(() => ({ json: { default_branch: "main" } }));
  assert.equal(await client.getDefaultBranch("me", "app"), "main");
  assert.equal(calls[0].url, "https://api.github.com/repos/me/app");
  assert.equal(calls[0].headers.Authorization, "Bearer secret-token");
  assert.equal(calls[0].headers.Accept, "application/vnd.github+json");
  assert.equal(calls[0].headers["User-Agent"], "PRPocket");
});

test("branch lookup keeps slashes, encodes the rest, and maps 404 to null", async () => {
  const { calls, client } = fake((c) =>
    c.url.endsWith("/missing") ? { status: 404, json: { message: "Not Found" } } : { json: { object: { sha: "abc" } } },
  );
  assert.equal(await client.getBranchSha(head), "abc");
  assert.equal(calls[0].url, "https://api.github.com/repos/me/app/git/ref/heads/prpocket/fix-1");
  assert.equal(await client.getBranchSha({ ...head, branch: "missing" }), null);
  await client.getBranchSha({ ...head, branch: "a b/c#d" });
  assert.ok(calls[2].url.endsWith("/heads/a%20b/c%23d"));
});

test("other errors are not hidden as a missing branch", async () => {
  const { client } = fake(() => ({ status: 500, json: { message: "boom" } }));
  await assert.rejects(() => client.getBranchSha(head), (e: unknown) => e instanceof GitHubError && e.status === 500);
});

test("fast-forward never forces", async () => {
  const { calls, client } = fake(() => ({ json: {} }));
  await client.fastForwardBranch({ ...head, branch: "fix/total" }, "bbb");
  assert.equal(calls[0].method, "PATCH");
  assert.equal(calls[0].url, "https://api.github.com/repos/me/app/git/refs/heads/fix/total");
  assert.deepEqual(calls[0].body, { sha: "bbb", force: false });
});

test("a refused fast-forward surfaces GitHub's reason", async () => {
  const { client } = fake(() => ({ status: 422, json: { message: "Update is not a fast forward" } }));
  await assert.rejects(
    () => client.fastForwardBranch(head, "x"),
    (e: unknown) => e instanceof GitHubError && e.status === 422 && /not a fast forward/.test(e.message),
  );
});

test("posting a comment returns its id and link", async () => {
  const { calls, client } = fake(() => ({ status: 201, json: { id: 42, html_url: "https://github.com/x/y/pull/7#c" } }));
  assert.deepEqual(await client.postComment({ owner: "up", repo: "app", number: 7 }, "@claude hi"), {
    id: "42",
    url: "https://github.com/x/y/pull/7#c",
  });
  assert.equal(calls[0].url, "https://api.github.com/repos/up/app/issues/7/comments");
  assert.deepEqual(calls[0].body, { body: "@claude hi" });
});

test("starting a workflow sends the ref and string inputs", async () => {
  const { calls, client } = fake(() => ({ status: 204 }));
  await client.startWorkflow({
    owner: "me",
    repo: "app",
    workflow: "prpocket-fix.yml",
    ref: "main",
    inputs: { branch: "fix/total", instruction: "go", request_id: "id1" },
  });
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].url, "https://api.github.com/repos/me/app/actions/workflows/prpocket-fix.yml/dispatches");
  assert.deepEqual(calls[0].body, { ref: "main", inputs: { branch: "fix/total", instruction: "go", request_id: "id1" } });
});

test("a run is found by its exact title and its status is mapped", async () => {
  const runs = [
    { id: 10, display_title: "PRPocket id10", status: "completed", conclusion: "failure", html_url: "u10" },
    { id: 1, display_title: "PRPocket id1", status: "completed", conclusion: "success", html_url: "u1" },
    { id: 2, display_title: "PRPocket id2", status: "waiting", conclusion: null, html_url: "u2" },
    { id: 3, display_title: "PRPocket id3", status: "in_progress", conclusion: null, html_url: "u3" },
  ];
  const { calls, client } = fake(() => ({ json: { workflow_runs: runs } }));
  const q = { owner: "me", repo: "app", workflow: "prpocket-fix.yml" };
  assert.deepEqual(await client.findWorkflowRun({ ...q, title: "PRPocket id1" }), {
    id: 1,
    status: "completed",
    conclusion: "success",
    url: "u1",
  });
  assert.equal((await client.findWorkflowRun({ ...q, title: "PRPocket id2" }))?.status, "queued");
  assert.equal((await client.findWorkflowRun({ ...q, title: "PRPocket id3" }))?.status, "in_progress");
  assert.equal(await client.findWorkflowRun({ ...q, title: "PRPocket nope" }), null);
  assert.match(calls[0].url, /\/actions\/workflows\/prpocket-fix\.yml\/runs\?event=workflow_dispatch&per_page=50$/);
});

test("an older run is looked for around the time it was started", async () => {
  const run = { id: 9, display_title: "PRPocket old", status: "completed", conclusion: "success", html_url: "u" };
  const { calls, client } = fake((c) => ({ json: { workflow_runs: c.url.includes("created=") ? [run] : [] } }));
  const q = { owner: "me", repo: "app", workflow: "prpocket-fix.yml", title: "PRPocket old" };
  assert.equal(await client.findWorkflowRun(q), null);
  assert.equal(calls.length, 1);
  assert.equal((await client.findWorkflowRun({ ...q, around: "2026-12-22T10:00:00.000Z" }))?.id, 9);
  assert.ok(decodeURIComponent(calls[2].url).endsWith("&created=2026-12-22T09:55:00.000Z..2026-12-22T10:30:00.000Z"));
});

test("a workflow run tells what it is called", async () => {
  const { calls, client } = fake((c) => (c.url.endsWith("/7") ? { json: { display_title: "PRPocket id1" } } : { status: 404, json: { message: "Not Found" } }));
  assert.equal(await client.getWorkflowRunTitle("me", "app", "7"), "PRPocket id1");
  assert.match(calls[0].url, /\/repos\/me\/app\/actions\/runs\/7$/);
  assert.equal(await client.getWorkflowRunTitle("me", "app", "8"), null);
});

test("a missing workflow file is an error, not an empty result", async () => {
  const { client } = fake(() => ({ status: 404, json: { message: "Not Found" } }));
  await assert.rejects(
    () => client.findWorkflowRun({ owner: "me", repo: "app", workflow: "prpocket-fix.yml", title: "t" }),
    (e: unknown) => e instanceof GitHubError && e.status === 404,
  );
});

test("rate limiting is named, and the token never appears in an error", async () => {
  const { client } = fake(() => ({ status: 403, json: { message: "API rate limit exceeded" }, headers: { "x-ratelimit-remaining": "0" } }));
  await assert.rejects(
    () => client.getDefaultBranch("me", "app"),
    (e: unknown) => e instanceof GitHubError && /rate limit reached/.test(e.message) && !e.message.includes("secret-token"),
  );
});

test("an unexpected response shape fails clearly", async () => {
  const { client } = fake(() => ({ json: { nothing: true } }));
  await assert.rejects(() => client.getDefaultBranch("me", "app"), /default_branch is missing/);
  await assert.rejects(() => client.getBranchSha(head), /object is missing/);
});

test("fork files are decoded as UTF-8, and a missing one is null", async () => {
  const content = Buffer.from("name: fix — ok\n").toString("base64").replace(/(.{8})/g, "$1\n");
  const { calls, client } = fake((c) => (c.url.endsWith("/nope") ? { status: 404 } : { json: { content } }));
  assert.equal(await client.getFile("me", "app", ".github/workflows/x.yml"), "name: fix — ok\n");
  assert.equal(calls[0].url, "https://api.github.com/repos/me/app/contents/.github/workflows/x.yml");
  assert.equal(await client.getFile("me", "app", "nope"), null);
});

test("an empty file is empty, and one too large to be sent is an error", async () => {
  const read = (encoding: string) => fake(() => ({ json: { content: "", encoding } })).client.getFile("me", "app", "package.json");
  assert.equal(await read("base64"), "");
  await assert.rejects(() => read("none"), GitHubError);
});

test("a label that means a folder in an address never reaches GitHub", async () => {
  const { calls, client } = fake(() => ({ json: [] }));
  for (const label of [".", ".."]) await assert.rejects(() => client.removeLabel({ owner: "up", repo: "app", number: 1 }, label), GitHubError);
  assert.equal(calls.length, 0);
  await client.removeLabel({ owner: "up", repo: "app", number: 1 }, "area/ui #1");
  assert.ok(calls[0].url.endsWith("/issues/1/labels/area%2Fui%20%231"));
});

test("hundreds of checks and statuses are all read", async () => {
  const { client } = fake((c) => {
    const page = Number(new URL(c.url).searchParams.get("page"));
    const many = <T>(total: number, one: (n: number) => T) => Array.from({ length: Math.min(100, Math.max(0, total - (page - 1) * 100)) }, (_, i) => one((page - 1) * 100 + i));
    if (c.url.includes("/check-runs")) return { json: { check_runs: many(410, (n) => ({ name: `c${n}`, status: "completed", conclusion: n === 409 ? "failure" : "success" })) } };
    if (c.url.includes("/status")) return { json: { statuses: many(130, (n) => ({ context: `s${n}`, state: n === 129 ? "failure" : "success" })) } };
    return { json: { workflow_runs: [] } };
  });
  const checks = await client.listChecks("up", "app", "abc");
  assert.equal(checks.length, 540);
  assert.deepEqual(checks.filter((c) => c.state === "failed").map((c) => c.name), ["c409", "s129"]);
});

test("workflow state and secret names are read; no permission means null", async () => {
  const ok = fake((c) =>
    c.url.includes("/secrets") ? { json: { secrets: [{ name: "A" }] } } : { json: { state: "active" } },
  );
  assert.equal(await ok.client.getWorkflowState("me", "app", "x.yml"), "active");
  assert.deepEqual(await ok.client.listSecretNames("me", "app"), ["A"]);
  const denied = fake(() => ({ status: 403, json: { message: "Resource not accessible" } }));
  assert.equal(await denied.client.listSecretNames("me", "app"), null);
  const limited = fake(() => ({ status: 403, json: {}, headers: { "x-ratelimit-remaining": "0" } }));
  await assert.rejects(() => limited.client.listSecretNames("me", "app"), /rate limit/);
});

test("the agent's closing message is read from the run's annotations", async () => {
  const notes = [{ title: "Node 20", message: "deprecated" }, { title: "PRPocket", message: " Nothing to do. " }];
  const { calls, client } = fake((c) => (c.url.endsWith("/jobs") ? { json: { jobs: [{ id: 9 }] } } : { json: notes }));
  assert.equal(await client.getRunNote("me", "app", 5), "Nothing to do.");
  assert.equal(await client.getRunNote("me", "app", 5, "Node 20"), "deprecated");
  calls.splice(2);
  assert.match(calls[1].url, /per_page=100/);
  assert.deepEqual(calls.map((c) => new URL(c.url).pathname), ["/repos/me/app/actions/runs/5/jobs", "/repos/me/app/check-runs/9/annotations"]);
  assert.equal(await fake(() => ({ status: 403, json: { message: "no" } })).client.getRunNote("me", "app", 5), null);
});

test("the error of a failed run comes from the job that failed", async () => {
  const errors = [{ annotation_level: "failure", path: ".github", message: "Claude Code is not installed on this repository." }, { annotation_level: "failure", path: ".github", message: "Process completed with exit code 1." }];
  const jobs = [{ id: 8, conclusion: "skipped" }, { id: 9, conclusion: "failure" }];
  const { calls, client } = fake((c) => (c.url.endsWith("/jobs") ? { json: { jobs } } : { json: errors }));
  assert.equal(await client.getRunError("me", "app", 5), "Claude Code is not installed on this repository.");
  assert.match(calls[1].url, /check-runs\/9\//);
  assert.equal(await fake(() => ({ json: { jobs: [{ id: 8, conclusion: "success" }] } })).client.getRunError("me", "app", 5), null);
  assert.equal(await fake(() => ({ status: 403, json: { message: "no" } })).client.getRunError("me", "app", 5), null);
});

test("failures come from annotations, then from the log, and a refusal is not an error", async () => {
  const { client } = fake((c) => {
    if (c.url.includes("/actions/runs")) return { json: { workflow_runs: [] } };
    if (c.url.includes("/commits/")) {
      const run = (id: number, conclusion: string) => ({ id, name: `c${id}`, status: "completed", conclusion });
      return { json: { check_runs: [run(1, "failure"), run(2, "success"), run(3, "failure"), run(4, "failure")] } };
    }
    if (c.url.includes("/check-runs/1/")) return { json: [{ annotation_level: "failure", path: "a.ts", start_line: 2, message: "bad type" }] };
    if (c.url.includes("/annotations")) return { json: [] };
    return c.url.includes("/jobs/3/") ? { json: "expected 2" } : { status: 403, json: { message: "no" } };
  });
  assert.deepEqual(await client.getFailures("up", "app", "abc"), [
    { name: "c1", error: "a.ts:2\nbad type" }, { name: "c3", error: '"expected 2"' }, { name: "c4", error: null },
  ]);
});

test("looks into failed checks: the log, else the step it stopped at", async () => {
  const run = (id: number, slug = "github-actions") => ({ id, name: `c${id}`, status: "completed", conclusion: "failure", app: { slug } });
  const at = (name: string) => ({ json: { steps: [{ name: "Set up job", conclusion: "success" }, { name, conclusion: "failure" }] } });
  const look = (runs: unknown[], log: object) => {
    const { client } = fake((c) => {
      if (c.url.includes("/actions/runs")) return { json: { workflow_runs: [] } };
      if (c.url.includes("/commits/")) return { json: { check_runs: runs } };
      if (c.url.includes("/annotations")) return { json: [{ annotation_level: "failure", path: ".github", message: "Process completed with exit code 1." }] };
      return c.url.endsWith("/logs") ? log : at(c.url.endsWith("/1") ? "Build project" : "Setup Java 17");
    });
    return client.lookIntoFailures("up", "app", "abc");
  };
  const refused = { status: 403, json: { message: "no" } };
  assert.deepEqual(await look([run(1), run(2), run(3, "dco")], refused), [{ hidden: true, step: "Build project" }, { outside: 'it stopped at "Setup Java 17", before it got to the code' }, {}]);
  assert.match((await look([run(1)], { json: "Download failed with status code 429" }))![0].outside!, /too many requests/);
  assert.deepEqual(await look([run(1)], { json: "expected 2" }), [{}]);
  assert.equal(await look([run(1), run(2), run(3), run(4)], refused), null);
});

test("what a workflow found before it ran again for the same commit doesn't count", async () => {
  const job = (suite: number, name: string, conclusion: string, slug = "github-actions") => ({ id: suite, name, status: "completed", conclusion, html_url: "https://github.com/x", check_suite: { id: suite }, app: { slug } });
  const flow = (id: number, workflow_id: number, suite: number, event = "pull_request", conclusion = "failure") => ({ id, workflow_id, check_suite_id: suite, event, head_branch: "b", status: "completed", conclusion, name: "w", html_url: "https://github.com/x" });
  const { client, calls } = fake((c) => {
    if (c.method === "POST") return { status: 201, json: {} };
    if (c.url.includes("/actions/runs")) return { json: { workflow_runs: [flow(20, 1, 200, "pull_request", "success"), flow(10, 1, 100), flow(9, 1, 90, "push"), flow(8, 2, 80), flow(7, 1, 70, "pull_request", "action_required")] } };
    if (c.url.includes("/check-runs?")) return { json: { check_runs: [job(200, "build", "success"), job(100, "build", "failure"), job(90, "build", "failure"), job(80, "lint", "failure"), job(300, "dco", "failure", "dco")] } };
    return { json: { statuses: [] } };
  });
  const checks = await client.listChecks("up", "app", "abc");
  assert.deepEqual(checks.map((c) => `${c.name} ${c.state}`), ["build passed", "build failed", "lint failed", "dco failed"]);
  assert.equal((await client.lookIntoFailures("up", "app", "abc"))?.length, 3);
  await client.rerunFailed("up", "app", "abc");
  assert.deepEqual(calls.filter((c) => c.method === "POST").map((c) => /runs\/(\d+)/.exec(c.url)![1]), ["9", "8"]);
});

test("stops a run, also when it just ended", async () => {
  const stop = (status: number) => fake(() => ({ status, json: {} }));
  const ok = stop(202);
  await ok.client.cancelRun("me", "app", 5);
  assert.deepEqual(ok.calls.map((c) => `${c.method} ${new URL(c.url).pathname}`), ["POST /repos/me/app/actions/runs/5/cancel"]);
  await stop(409).client.cancelRun("me", "app", 5);
  await assert.rejects(() => stop(502).client.cancelRun("me", "app", 5));
});

test("starts failed workflows again, and says so when it may not", async () => {
  const runs = [{ id: 1, status: "completed", conclusion: "success" }, { id: 2, status: "completed", conclusion: "failure" }, { id: 3, status: "in_progress", conclusion: null }];
  const start = (answer: object, found: unknown[] = runs) => fake((c) => (c.method === "GET" ? { json: { workflow_runs: found } } : answer));
  const ok = start({ status: 201, json: {} });
  assert.equal(await ok.client.rerunFailed("up", "app", "abc"), true);
  assert.deepEqual(ok.calls.filter((c) => c.method === "POST").map((c) => new URL(c.url).pathname), ["/repos/up/app/actions/runs/2/rerun-failed-jobs"]);
  assert.equal(await start({ status: 403, json: { message: "Must have admin rights" } }).client.rerunFailed("up", "app", "abc"), false);
  assert.equal(await start({ status: 201, json: {} }, []).client.rerunFailed("up", "app", "abc"), false);
  const lost = start({ status: 502, json: {} });
  await assert.rejects(() => lost.client.rerunFailed("up", "app", "abc"));
  assert.equal(lost.calls.filter((c) => c.method === "POST").length, 1, "never sent twice");
});

test("behindBy counts missing commits, and mergeInto reports whether anything was merged", async () => {
  const { calls, client } = fake((c) => (c.method === "GET" ? { json: { behind_by: 58 } } : { status: 201, json: { sha: "m1" } }));
  assert.equal(await client.behindBy({ owner: "up", repo: "app", number: 1 }, "dev", { ...head, branch: "fix/a" }), 58);
  assert.match(calls[0].url, /\/repos\/up\/app\/compare\/dev\.\.\.me%3Afix%2Fa\?/);
  assert.equal(await client.mergeInto(head, "abc", "Merge"), true);
  assert.deepEqual(calls[1].body, { base: head.branch, head: "abc", commit_message: "Merge" });
  assert.equal(await fake(() => ({ status: 204 })).client.mergeInto(head, "abc", "Merge"), false);
  assert.equal(await fake(() => ({ status: 404, json: {} })).client.behindBy({ owner: "up", repo: "app", number: 1 }, "dev", head), null);
});
