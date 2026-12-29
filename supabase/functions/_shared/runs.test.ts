import assert from "node:assert/strict";
import { test } from "node:test";
import { WORKFLOW_VERSION } from "../../../packages/agents/src/workflow.ts";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { ACTIVE, confirmRun, discardRun, getDiff, getRun, keepRun, startRun, type RunDeps, type RunRow, type RunStore } from "./runs.ts";

const PR = "11111111-1111-4111-8111-111111111111";
const KEY = "22222222-2222-4222-8222-222222222222";
const ID = "33333333-3333-4333-8333-333333333333";
const WORKFLOW = 'git switch -c "prpocket/fix-${{ inputs.request_id }}"\n          persist-credentials: false\n';

function setup() {
  const rows: (RunRow & { user: string })[] = [];
  const store: RunStore = {
    async create(user, run) {
      if (rows.some((r) => r.user === user && r.requestKey === run.requestKey)) return "duplicate";
      if (rows.some((r) => r.user === user && r.prId === run.prId && r.mode === run.mode && ACTIVE.includes(r.state))) return "active";
      rows.push({ ...run, user, handle: null, state: "queued", stagedSha: null, reason: null, note: null, logUrl: null });
      return "created";
    },
    byRequestKey: async (user, key) => rows.find((r) => r.user === user && r.requestKey === key) ?? null,
    get: async (user, id) => rows.find((r) => r.user === user && r.id === id) ?? null,
    async update(user, id, patch) {
      const row = rows.find((r) => r.user === user && r.id === id)!;
      if (ACTIVE.includes(row.state)) Object.assign(row, patch);
    },
    async move(user, id, from, to) {
      const row = rows.find((r) => r.user === user && r.id === id && r.state === from);
      if (row) row.state = to;
      return row !== undefined;
    },
    async latestFor(user, prId, mode) {
      const all = rows.filter((r) => r.user === user && r.prId === prId && r.mode === mode);
      return all.findLast((r) => ACTIVE.includes(r.state)) ?? all.at(-1) ?? null;
    },
    asideFor: async (user, prId) => rows.findLast((r) => r.user === user && r.prId === prId && r.state === "aside") ?? null,
    activeFor: async () => [],
  };
  const branches: Record<string, string> = { fix: "a1" };
  const world = {
    stops: 0,
    stopError: null as Error | null,
    onWait: () => undefined as void,
    branches,
    started: 0,
    inputs: {} as Record<string, string>,
    workflow: WORKFLOW,
    id: ID,
    role: "author" as "author" | "reviewer",
    fork: { owner: "me", repo: "r" } as null | { owner: string; repo: string },
    run: null as null | { status: string; conclusion: string | null; url: string },
    secrets: ["CLAUDE_CODE_OAUTH_TOKEN"],
    startError: null as null | Error,
    note: null as null | string,
    error: null as null | string,
    merged: null as null | string,
    inProject: true,
    compared: {} as Record<string, unknown[]>,
    compareFails: "",
    failures: null as null | { name: string; error: string | null }[],
    prBranch: "fix",
    author: "me",
    trees: {} as Record<string, string>,
    deleteError: null as null | Error,
    replaced: [] as unknown[],
    /** The pictures on the server, with the run they belong to. */
    pictures: {} as Record<string, string | null>,
  };
  const github = {
    getPull: async () => ({ open: true, title: "Fix dates", headSha: "a1", baseBranch: "dev", head: { owner: "me", repo: "r", branch: world.prBranch } }),
    getLogin: async () => "me",
    findFork: async () => world.fork,
    listChecks: async () => [],
    branchCommits: async () => ({
      mergeBase: "d1",
      commits: [
        { sha: "a1", tree: "ta", parents: ["d1"], message: "Mine", login: world.author, email: "me@example.test" },
        { sha: "b2", tree: "tb", parents: ["a1"], message: "Claude's", login: "claude[bot]", email: "" },
      ],
    }),
    commitTree: async (_head: unknown, c: { tree: string; parents: string[] }) => `one:${c.parents.join()}:${c.tree}`,
    replaceBranch: async ({ branch }: { branch: string }, from: string, to: string) => {
      world.replaced.push([branch, from, to]);
      branches[branch] = to;
    },
    treeOf: async (_owner: string, _repo: string, sha: string) => world.trees[sha] ?? null,
    deleteBranch: async ({ branch }: { branch: string }, sha: string) => {
      if (world.deleteError) throw world.deleteError;
      if (branches[branch] === sha) delete branches[branch];
    },
    getFile: async () => world.workflow,
    getWorkflowState: async () => "active",
    listSecretNames: async () => world.secrets,
    getDefaultBranch: async () => "main",
    getBranchSha: async ({ branch }: { branch: string }) => branches[branch] ?? null,
    startWorkflow: async ({ inputs }: { inputs: Record<string, string> }) => {
      world.inputs = inputs;
      if (world.startError) throw world.startError;
      world.started++;
    },
    findWorkflowRun: async () => world.run,
    getRunNote: async () => world.note,
    getRunError: async () => world.error,
    getFailures: async () => {
      if (world.failures === null) throw new GitHubError("no", 502);
      return world.failures;
    },
    cancelRun: async () => {
      world.stops++;
      if (world.stopError) throw world.stopError;
    },
    getRunSteps: async () => world.run?.status === "queued" ? [] : [{ name: "Set up job", status: "in_progress", conclusion: null, startedAt: "2026-12-22T10:00:00Z", completedAt: null }],
    fastForwardBranch: async ({ branch }: { branch: string }, sha: string) => void (branches[branch] = sha),
    commitAsUser: async (_head: unknown, base: string, staged: string) => `own:${base}:${staged}`,
    commitsSince: async () => [{ sha: "b2", tree: "t", parents: world.merged ? ["a1", world.merged] : ["a1"], message: "m" }],
    contains: async () => world.inProject,
    compare: async (_owner: string, _repo: string, base: string, tip: string) => {
      if (base === world.compareFails) throw new GitHubError("took too long", 500);
      return { truncated: false, files: world.compared[`${base}...${tip}`] ?? [{ path: "a.js", additions: 1, deletions: 0, status: "modified", sha: "s", patch: "+x" }] };
    },
  };
  let now = Date.parse("2026-12-22T10:00:00Z");
  const deps: RunDeps = {
    store,
    pr: async (user) => (user === "u" ? { owner: "up", repo: "r", number: 1 } : null),
    anyPr: async (user) => (user === "u" ? { owner: "up", repo: "r", number: 1, role: world.role } : null),
    github: async () => github as never,
    references: {
      bind: async (user, run, place, ids) => {
        assert.deepEqual([user, place], ["u", "me/r"]);
        const free = ids.filter((id) => world.pictures[id] === null);
        for (const id of free) world.pictures[id] = run;
        return free.length === ids.length;
      },
      release: async (_user, run) => void Object.keys(world.pictures).forEach((id) => world.pictures[id] === run && (world.pictures[id] = null)),
      drop: async (_user, run) => void Object.keys(world.pictures).forEach((id) => world.pictures[id] === run && delete world.pictures[id]),
    },
    now: () => now,
    wait: async () => world.onWait(),
    newId: () => world.id,
  };
  const stage = () => {
    world.run = { status: "completed", conclusion: "success", url: "https://github.com/me/r/actions/runs/1" };
    branches[`prpocket/fix-${ID}`] = "b2";
  };
  return { deps, world, rows, stage, later: (ms: number) => (now += ms) };
}
const body = { instruction: "fix it", requestKey: KEY };

test("start, follow, review and push", async () => {
  const { deps, world, stage } = setup();
  assert.equal((await startRun(deps, "u", PR, body)).state, "queued");
  assert.equal((await startRun(deps, "u", PR, body)).id, ID);
  assert.equal(world.started, 1);
  stage();
  const staged = await getRun(deps, "u", ID);
  assert.deepEqual([staged.state, staged.stagedSha], ["staged", "b2"]);
  assert.equal(world.branches.fix, "a1", "nothing moves before the user confirms");
  const shown = await getDiff(deps, "u", ID);
  assert.deepEqual([shown.files[0].patch, shown.message], ["+x", "m"]);
  await assert.rejects(confirmRun(deps, "u", ID, { stagedSha: "other" }), { code: "staged_changed" });
  assert.equal((await confirmRun(deps, "u", ID, { stagedSha: "b2" })).state, "confirmed");
  assert.equal(world.branches.fix, "own:a1:b2", "the user's own commit, not Claude's");
});

const STAGING = `prpocket/fix-${ID}`;
async function staged() {
  const all = setup();
  await startRun(all.deps, "u", PR, body);
  all.stage();
  await getRun(all.deps, "u", ID);
  return all;
}

test("one commit replaces the history only when asked, and the run stays confirmed", async () => {
  const { deps, world } = await staged();
  assert.deepEqual((await getDiff(deps, "u", ID)).oneCommit, { wanted: false, commits: 2, message: "Mine" });
  await assert.rejects(confirmRun(deps, "u", ID, { stagedSha: "other", oneCommit: true }), { code: "staged_changed" });
  const done = await confirmRun(deps, "u", ID, { stagedSha: "b2", oneCommit: true });
  assert.equal(done.state, "confirmed");
  assert.deepEqual(world.replaced, [["fix", "a1", "one:d1:tb"]]);
  assert.equal(world.branches[STAGING], undefined);
  assert.equal((await getRun(deps, "u", ID)).state, "confirmed");

  const plain = await staged();
  await confirmRun(plain.deps, "u", ID, { stagedSha: "b2", oneCommit: "true" });
  assert.deepEqual(plain.world.replaced, []);
});

test("one commit is refused, not pushed another way, when it isn't safe", async () => {
  for (const [change, code] of [
    [(w) => void (w.author = "ada"), "invalid_request"],
    [(w) => void (w.branches.fix = "c3"), "branch_moved"],
    [(w) => void (w.prBranch = "other"), "branch_moved"],
  ] as [(w: ReturnType<typeof setup>["world"]) => void, string][]) {
    const { deps, world } = await staged();
    change(world);
    const before = { ...world.branches };
    await assert.rejects(confirmRun(deps, "u", ID, { stagedSha: "b2", oneCommit: true }), { code });
    assert.deepEqual([world.branches, world.replaced], [before, []]);
  }
});

test("a push whose answer was lost is recognised by its files", async () => {
  const { deps, world } = await staged();
  world.branches.fix = "z9";
  world.trees = { z9: "someone else's", b2: "tb" };
  assert.equal((await getRun(deps, "u", ID)).state, "staged");
  world.trees.z9 = "tb";
  assert.equal((await getRun(deps, "u", ID)).state, "confirmed");
});

test("two phones confirm at once: one push, and both hear that it worked", async () => {
  const { deps, world } = await staged();
  world.trees = { b2: "tb", "own:a1:b2": "tb" };
  const github = await deps.github();
  let moves = 0;
  const move = github.fastForwardBranch.bind(github);
  github.fastForwardBranch = async (head, sha) => {
    // The other phone's push arrives just before this one's.
    if (moves++ === 0) await confirmRun(deps, "u", ID, { stagedSha: "b2" });
    if (world.branches.fix !== "a1") throw new GitHubError("Update is not a fast forward", 422);
    await move(head, sha);
  };
  assert.equal((await confirmRun(deps, "u", ID, { stagedSha: "b2" })).state, "confirmed");
  assert.equal(world.branches.fix, "own:a1:b2");
});

test("a push without an answer is not called refused, and counts when it worked", async () => {
  const { deps, world } = await staged();
  const github = await deps.github();
  github.fastForwardBranch = async () => { throw new GitHubError("GitHub did not answer", 0); };
  await assert.rejects(confirmRun(deps, "u", ID, { stagedSha: "b2" }), /did not say whether/);
  world.trees = { b2: "tb", own: "tb" };
  github.fastForwardBranch = async () => {
    world.branches.fix = "own";
    throw new GitHubError("GitHub did not answer", 0);
  };
  assert.equal((await confirmRun(deps, "u", ID, { stagedSha: "b2" })).state, "confirmed");
});

test("a discard doesn't undo a push that finishes at the same moment", async () => {
  const { deps, rows } = await staged();
  const { move } = deps.store;
  deps.store.move = async (...args) => {
    rows[0].state = "confirmed";
    return move(...args);
  };
  assert.equal((await discardRun(deps, "u", ID)).state, "confirmed");
  assert.equal(rows[0].state, "confirmed");
});

test("the staging branch goes after a confirm or a discard, if it has not moved, and never fails either", async () => {
  const pushed = await staged();
  await confirmRun(pushed.deps, "u", ID, { stagedSha: "b2" });
  assert.deepEqual(Object.keys(pushed.world.branches), ["fix"]);

  const dropped = await staged();
  await discardRun(dropped.deps, "u", ID);
  assert.deepEqual(dropped.world.branches, { fix: "a1" });

  const newer = await staged();
  newer.world.branches[STAGING] = "newer";
  await discardRun(newer.deps, "u", ID);
  assert.equal(newer.world.branches[STAGING], "newer");

  const failing = await staged();
  failing.world.deleteError = new GitHubError("no", 403);
  assert.equal((await confirmRun(failing.deps, "u", ID, { stagedSha: "b2" })).state, "confirmed");

  const foreign = await staged();
  foreign.rows[0].handle!.stagingBranch = "someones-branch";
  foreign.world.branches["someones-branch"] = "b2";
  await discardRun(foreign.deps, "u", ID);
  assert.equal(foreign.world.branches["someones-branch"], "b2");
});

test("a file Claude renamed says so before the push", async () => {
  const { deps, world } = await staged();
  world.compared["a1...b2"] = [{ path: "b.js", from: "a.js", additions: 1, deletions: 0, status: "renamed", sha: "s", patch: "+x" }];
  assert.deepEqual((await getDiff(deps, "u", ID)).files, [{ path: "b.js", additions: 1, deletions: 0, note: "Renamed from a.js.", patch: "+x" }]);
});

test("a merge shows only the files Claude decided on, and only if the project has that code", async () => {
  const { deps, world, stage } = setup();
  await startRun(deps, "u", PR, body);
  stage();
  await getRun(deps, "u", ID);
  const f = (path: string, patch: string) => ({ path, additions: 1, deletions: 0, status: "modified", sha: "s", patch });
  world.merged = "d9";
  world.compared = {
    "a1...b2": [f("conflict.ts", "+both"), f("dev-only.ts", "+dev"), f("clean.ts", "+dev")],
    "d9...a1": [f("conflict.ts", "+mine"), f("clean.ts", "+same")],
    "d9...b2": [f("conflict.ts", "+resolved"), f("clean.ts", "+same")],
  };
  const diff = await getDiff(deps, "u", ID);
  assert.deepEqual(diff.files, [{ path: "conflict.ts", additions: 1, deletions: 0, patch: "+both" }]);
  assert.deepEqual([diff.merge, diff.truncated], [{ from: "dev", otherFiles: 2 }, false]);
  world.inProject = false;
  const all = await getDiff(deps, "u", ID);
  assert.deepEqual([all.files.length, all.merge], [3, undefined]);
  world.inProject = true;
  world.compareFails = "d9";
  const unsure = await getDiff(deps, "u", ID);
  assert.deepEqual([unsure.files.length, unsure.merge], [3, undefined], "what can't be told apart is shown whole");
});

test("refuses when the branch moved", async () => {
  const { deps, world, stage } = setup();
  await startRun(deps, "u", PR, body);
  stage();
  await getRun(deps, "u", ID);
  world.branches.fix = "c3";
  await assert.rejects(confirmRun(deps, "u", ID, { stagedSha: "b2" }), { code: "branch_moved" });
});

test("another user sees neither the PR nor the run", async () => {
  const { deps } = setup();
  await assert.rejects(startRun(deps, "v", PR, body), { code: "not_found" });
  await startRun(deps, "u", PR, body);
  await assert.rejects(getRun(deps, "v", ID), { code: "not_found" });
  await assert.rejects(confirmRun(deps, "v", ID, { stagedSha: "b2" }), { code: "not_found" });
});

test("one active run, until discarded", async () => {
  const { deps } = setup();
  await startRun(deps, "u", PR, body);
  const second = { ...body, requestKey: "44444444-4444-4444-8444-444444444444" };
  await assert.rejects(startRun(deps, "u", PR, second), { code: "run_active" });
  assert.equal((await discardRun(deps, "u", ID)).state, "discarded");
});

test("giving up on a run stops it on GitHub, but never fails because of that", async () => {
  const running = { status: "in_progress", conclusion: null, url: "u" };
  const { deps, world } = setup();
  await startRun(deps, "u", PR, body);
  // GitHub lists it a moment later.
  world.onWait = () => void (world.run = running);
  await discardRun(deps, "u", ID);
  assert.equal(world.stops, 1);
  await discardRun(deps, "u", ID);
  assert.equal(world.stops, 1);

  const refused = setup();
  await startRun(refused.deps, "u", PR, body);
  Object.assign(refused.world, { run: running, stopError: new GitHubError("no", 502) });
  assert.equal((await discardRun(refused.deps, "u", ID)).state, "discarded");

  const ready = await staged();
  await discardRun(ready.deps, "u", ID);
  assert.equal(ready.world.stops, 0, "a finished one has nothing to stop");
});

test("checks input, setup and installation", async () => {
  const { deps, world, rows } = setup();
  await assert.rejects(startRun(deps, "u", PR, { ...body, instruction: " " }), { code: "invalid_request" });
  world.secrets = [];
  await assert.rejects(startRun(deps, "u", PR, body), { code: "setup_incomplete" });
  world.secrets = ["ANTHROPIC_API_KEY"];
  world.startError = new GitHubError("no", 403);
  await assert.rejects(startRun(deps, "u", PR, body), /Install the PRPocket GitHub App/);
  assert.equal(rows[0].state, "failed");
  world.startError = new GitHubError("GitHub POST /x failed (422): Actions has been disabled for this repository.", 422);
  await assert.rejects(startRun(deps, "u", PR, { ...body, requestKey: PR }), /Actions turned off for me\/r/);
});

test("a run GitHub never lists fails", async () => {
  const { deps, later } = setup();
  await startRun(deps, "u", PR, body);
  later(31 * 60_000);
  assert.equal((await getRun(deps, "u", ID)).state, "failed");
});

test("a run that waits long for its turn is not given up", async () => {
  const { deps, world, later } = setup();
  await startRun(deps, "u", PR, body);
  later(31 * 60_000);
  world.run = { status: "queued", conclusion: null, url: "https://github.com/me/r/actions/runs/1" };
  assert.equal((await getRun(deps, "u", ID)).state, "queued");
});

test("a finished change stays ready when its run is too old for GitHub's list", async () => {
  const { deps, world, later } = await staged();
  world.run = null;
  later(3 * 86_400_000);
  const run = await getRun(deps, "u", ID);
  assert.deepEqual([run.state, run.stagedSha], ["staged", "b2"]);
});

test("a start without an answer is followed, so Claude isn't started twice", async () => {
  const { deps, world, stage } = setup();
  world.startError = new GitHubError("GitHub did not answer", 0);
  assert.equal((await startRun(deps, "u", PR, body)).state, "queued");
  await assert.rejects(startRun(deps, "u", PR, { ...body, requestKey: PR }), { code: "run_active" });
  stage();
  assert.equal((await getRun(deps, "u", ID)).state, "staged");
});

test("shows live stages, and says what to do about a rejected token", async () => {
  const { deps, world } = setup();
  await startRun(deps, "u", PR, body);
  world.run = { status: "in_progress", conclusion: null, url: "https://github.com/me/r/actions/runs/1" };
  assert.deepEqual((await getRun(deps, "u", ID)).stages?.[0], { label: "Starting a machine", state: "running", startedAt: "2026-12-22T10:00:00Z" });
  world.run = { ...world.run, status: "completed", conclusion: "failure" };
  world.note = "Failed to authenticate. API Error: 401 Invalid bearer token";
  assert.match((await getRun(deps, "u", ID)).reason ?? "", /copy the whole token/);
});

test("sends the failing checks' errors when asked, and starts without them if GitHub won't say", async () => {
  const one = setup();
  one.world.failures = [{ name: "e2e", error: "button not found" }, { name: "lint", error: null }];
  assert.equal((await startRun(one.deps, "u", PR, { ...body, includeFailures: true })).instruction, 'fix it\n\nOutput of the failing check "e2e":\nbutton not found');
  const two = setup();
  assert.equal((await startRun(two.deps, "u", PR, { ...body, includeFailures: true })).instruction, "fix it");
});

const SECOND = "55555555-5555-4555-8555-555555555555";
const next = { instruction: "shorter please", requestKey: "66666666-6666-4666-8666-666666666666", follows: ID };
/** A finished change with a report, in a fork whose workflow is current, and ids ready for a second run. */
async function reported() {
  const all = setup();
  all.world.workflow = `# ${WORKFLOW_VERSION}\n${WORKFLOW}`;
  all.world.note = "SUMMARY: Fixed it.\nTESTS: passed";
  await startRun(all.deps, "u", PR, body);
  all.stage();
  const first = await getRun(all.deps, "u", ID);
  all.world.id = SECOND;
  all.world.run = null;
  return { ...all, first, state: () => all.rows.map((r) => r.state) };
}
const finish = (world: ReturnType<typeof setup>["world"], conclusion = "success") =>
  (world.run = { status: "completed", conclusion, url: "https://github.com/me/r/actions/runs/2" });

test("a finished change comes with Claude's report", async () => {
  const { first } = await reported();
  assert.deepEqual(first.report, { summary: "Fixed it.", items: [], tests: { result: "passed" }, unsure: [] });
  assert.equal(first.replaces, undefined);
});

test("a follow-up builds on the staged change and takes its place once pushed", async () => {
  const { deps, world, state } = await reported();
  const run = await startRun(deps, "u", PR, next);
  assert.deepEqual([run.replaces, run.instruction, state()], [ID, "shorter please", ["replaced", "queued"]]);
  assert.equal(world.inputs.start, STAGING);
  assert.match(world.inputs.instruction, /^shorter please\n\n[\s\S]*fix it[\s\S]*Fixed it\./);
  world.branches[`prpocket/fix-${SECOND}`] = "c3";
  finish(world);
  assert.equal((await getRun(deps, "u", SECOND)).state, "staged");
  assert.equal(world.branches[STAGING], "b2", "kept until the follow-up is pushed");
  await confirmRun(deps, "u", SECOND, { stagedSha: "c3" });
  assert.equal(world.branches.fix, "own:a1:c3");
  assert.deepEqual(Object.keys(world.branches), ["fix"]);
});

test("the earlier change comes back when its follow-up fails, is discarded or never starts", async () => {
  const failed = await reported();
  await startRun(failed.deps, "u", PR, next);
  finish(failed.world, "failure");
  assert.equal((await getRun(failed.deps, "u", SECOND)).state, "failed");
  assert.deepEqual(failed.state(), ["staged", "failed"]);

  const given = await reported();
  await startRun(given.deps, "u", PR, next);
  await discardRun(given.deps, "u", SECOND);
  assert.deepEqual(given.state(), ["staged", "discarded"]);
  assert.equal(given.world.branches[STAGING], "b2");

  const refused = await reported();
  refused.world.startError = new GitHubError("no", 500);
  await assert.rejects(startRun(refused.deps, "u", PR, next), { code: "github_error" });
  assert.deepEqual(refused.state(), ["staged", "failed"]);
});

test("the earlier change also comes back when its follow-up was cut short while starting", async () => {
  for (const end of [async (all: Awaited<ReturnType<typeof reported>>) => void (await discardRun(all.deps, "u", SECOND)), async (all: Awaited<ReturnType<typeof reported>>) => {
    all.later(31 * 60_000);
    await getRun(all.deps, "u", SECOND);
  }]) {
    const all = await reported();
    await startRun(all.deps, "u", PR, next);
    all.rows[1].handle = null;
    await end(all);
    assert.equal(all.state()[0], "staged");
  }
});

test("a follow-up is refused when a branch moved, and leaves the change alone", async () => {
  const { deps, world, state } = await reported();
  world.branches.fix = "zz";
  await assert.rejects(startRun(deps, "u", PR, next), { code: "branch_moved" });
  world.branches.fix = "a1";
  world.branches[STAGING] = "zz";
  await assert.rejects(startRun(deps, "u", PR, next), { code: "staged_changed" });
  assert.deepEqual(state(), ["staged"]);
});

test("a question runs next to a staged change, is answered, and leads back to it", async () => {
  const { deps, world, state } = await reported();
  const ask = await startRun(deps, "u", PR, { ...next, mode: "ask" });
  assert.deepEqual([ask.mode, ask.replaces, world.inputs.mode, world.inputs.start], ["ask", undefined, "ask", STAGING]);
  assert.deepEqual(state(), ["staged", "queued"]);
  assert.match(world.inputs.instruction, /"git diff a1 HEAD" shows exactly that change/);
  world.note = "Because of a.js.";
  finish(world);
  const answered = await getRun(deps, "u", SECOND);
  assert.deepEqual([answered.state, answered.answer, answered.report], ["answered", "Because of a.js.", undefined]);
  const change = await getRun(deps, "u", ID);
  assert.deepEqual([change.state, change.question?.id, change.question?.answer], ["staged", SECOND, "Because of a.js."], "shown with the change it is about");

  world.id = "77777777-7777-4777-8777-777777777777";
  const doIt = await startRun(deps, "u", PR, { instruction: "Do it", requestKey: world.id, follows: SECOND });
  assert.deepEqual([doIt.replaces, world.inputs.start, state()], [ID, STAGING, ["replaced", "answered", "queued"]]);
  assert.match(world.inputs.instruction, /Because of a\.js/);
});

test("a retry of a failed follow-up goes on from the change that came back", async () => {
  const { deps, world, state } = await reported();
  await startRun(deps, "u", PR, next);
  finish(world, "failure");
  await getRun(deps, "u", SECOND);
  world.id = "77777777-7777-4777-8777-777777777777";
  const again = await startRun(deps, "u", PR, { instruction: "Try again", requestKey: world.id, follows: SECOND, model: "stronger" });
  assert.deepEqual([again.replaces, again.model, world.inputs.start, world.inputs.model], [ID, "stronger", STAGING, "stronger"]);
  assert.match(world.inputs.instruction, /shorter please/);
  assert.deepEqual(state(), ["replaced", "failed", "queued"]);
});

test("a model is one of two choices, and only sent to a workflow that takes it", async () => {
  const { deps, world, state } = await reported();
  await assert.rejects(startRun(deps, "u", PR, { ...next, model: "opus --dangerously-skip-permissions" }), { code: "invalid_request" });
  world.workflow = world.workflow.replace(WORKFLOW_VERSION, "prpocket-workflow: 6");
  await assert.rejects(startRun(deps, "u", PR, { ...next, model: "faster" }), { code: "setup_incomplete", message: /or choose Automatic/i });
  assert.deepEqual(state(), ["staged"]);
  assert.equal((await startRun(deps, "u", PR, { ...next, mode: "ask" })).model, undefined, "that copy still answers questions");
  assert.equal("model" in world.inputs, false);
});

test("an older workflow still makes changes, but is not sent questions or follow-ups", async () => {
  const { deps, world, state } = await reported();
  world.workflow = WORKFLOW;
  await assert.rejects(startRun(deps, "u", PR, next), { code: "setup_incomplete" });
  await assert.rejects(startRun(deps, "u", PR, { ...body, requestKey: next.requestKey, mode: "ask" }), { code: "setup_incomplete" });
  assert.deepEqual(state(), ["staged"]);
  const plain = setup();
  await startRun(plain.deps, "u", PR, body);
  assert.deepEqual(Object.keys(plain.world.inputs), ["branch", "instruction", "request_id"]);
});

test("a follow-up can't reach another user's run", async () => {
  const { deps } = await reported();
  await assert.rejects(startRun(deps, "u", PR, { ...next, follows: SECOND }), { code: "not_found" });
  await assert.rejects(startRun(deps, "u", PR, { ...next, mode: "other" }), { code: "invalid_request" });
});

test("a question about someone else's PR runs in the user's own fork, for the commit shown", async () => {
  const { deps, world } = setup();
  world.workflow = `# ${WORKFLOW_VERSION}\n${WORKFLOW}`;
  world.role = "reviewer";
  deps.pr = async () => { throw new Error("work on the branch must not be offered"); };
  const ask = { ...body, mode: "ask" };
  const run = await startRun(deps, "u", PR, ask);
  assert.deepEqual([run.mode, run.readSha], ["ask", "a1"]);
  assert.deepEqual([world.inputs.pull, world.inputs.commit, world.inputs.mode], ["up/r#1", "a1", "ask"]);
  world.note = "It renames a button.";
  world.run = { status: "completed", conclusion: "success", url: "https://github.com/me/r/actions/runs/1" };
  assert.equal((await getRun(deps, "u", ID)).answer, "It renames a button.");
  await assert.rejects(startRun(deps, "u", PR, { ...next, mode: "change" }), /must not be offered/);
});

test("without a fork there is nowhere to read", async () => {
  const { deps, world } = setup();
  world.role = "reviewer";
  world.fork = null;
  await assert.rejects(startRun(deps, "u", PR, { ...body, mode: "ask" }), { code: "setup_incomplete", message: /Fork up\/r/ });
  assert.equal(world.started, 0);
});

test("a finished change is kept when GitHub no longer lists its run", async () => {
  const { deps, world, later } = await staged();
  world.run = null;
  later(100 * 86_400_000);
  assert.equal((await getRun(deps, "u", ID)).state, "staged");
});

test("a run left alone for days is settled when it is looked at again", async () => {
  const { deps, stage, later } = setup();
  await startRun(deps, "u", PR, body);
  const github = await deps.github();
  let around: string | undefined;
  const find = github.findWorkflowRun;
  github.findWorkflowRun = async (query) => {
    around = query.around;
    return find(query);
  };
  await getRun(deps, "u", ID);
  assert.equal(around, undefined);
  stage();
  later(5 * 86_400_000);
  assert.equal((await getRun(deps, "u", ID)).state, "staged");
  assert.equal(around, "2026-12-22T10:00:00.000Z", "newer runs may have pushed it off the first page");
});

test("a run whose repository is gone ends after a day, not before", async () => {
  const { deps, later } = setup();
  await startRun(deps, "u", PR, body);
  (await deps.github()).findWorkflowRun = async () => { throw new GitHubError("Not Found", 404); };
  later(3_600_000);
  await assert.rejects(getRun(deps, "u", ID), { status: 404 });
  later(86_400_000);
  const view = await getRun(deps, "u", ID);
  assert.deepEqual([view.state, view.about], ["failed", { kind: "pr", owner: "up", repo: "r", number: 1, title: "Fix dates" }]);
});

/** Two finished tries at the same task. */
async function twoTries() {
  const all = await reported();
  const second = await startRun(all.deps, "u", PR, { ...body, requestKey: SECOND, another: true, model: "stronger" });
  all.world.branches[`prpocket/fix-${SECOND}`] = "c3";
  return { ...all, second };
}

test("another try starts over next to the finished change, and the user keeps one", async () => {
  const { deps, world, state, second } = await twoTries();
  assert.deepEqual([second.replaces, second.follows, world.inputs.start, state()], [undefined, undefined, undefined, ["aside", "queued"]]);
  assert.doesNotMatch(world.inputs.instruction, /Fixed it/, "it isn't told about the first");
  assert.equal((await getRun(deps, "u", ID)).other?.state, "queued");
  await assert.rejects(keepRun(deps, "u", ID), { code: "run_active" });
  finish(world);
  const staged = await getRun(deps, "u", SECOND);
  assert.deepEqual([staged.state, staged.other?.id, staged.other?.state], ["staged", ID, "aside"]);
  assert.equal((await getDiff(deps, "u", ID)).stagedSha, "b2", "both can be read");
  await assert.rejects(confirmRun(deps, "u", ID, { stagedSha: "b2" }), { code: "invalid_request" });

  const kept = await keepRun(deps, "u", ID);
  assert.deepEqual([kept.state, kept.other?.id, state()], ["staged", SECOND, ["staged", "aside"]]);
  assert.equal((await keepRun(deps, "u", ID)).state, "staged", "twice is fine");
  await confirmRun(deps, "u", ID, { stagedSha: "b2" });
  assert.deepEqual([world.branches.fix, state()], ["own:a1:b2", ["confirmed", "discarded"]]);
  assert.deepEqual(Object.keys(world.branches), ["fix"], "neither leaves a branch behind");
  await assert.rejects(keepRun(deps, "u", SECOND), { code: "invalid_request" });
});

test("another try can be by another agent, once that one has a key", async () => {
  const { deps, world, state } = await reported();
  world.workflow = `# ${WORKFLOW_VERSION}\n${WORKFLOW}`;
  const another = { ...body, requestKey: SECOND, another: true, agent: "gemini" };
  await assert.rejects(startRun(deps, "u", PR, another), { code: "setup_incomplete" });
  assert.deepEqual(state(), ["staged"], "the first try stays as it was");
  world.secrets = [...world.secrets, "GEMINI_API_KEY"];
  assert.equal((await startRun(deps, "u", PR, another)).agent, "gemini");
  assert.equal(world.inputs.agent, "gemini");
  world.branches[`prpocket/fix-${SECOND}`] = "c3";
  finish(world);
  const second = await getRun(deps, "u", SECOND);
  assert.deepEqual([second.state, second.other?.id, second.other?.agent], ["staged", ID, undefined]);
  assert.equal((await getRun(deps, "u", ID)).other?.agent, "gemini");
});

test("the first try comes back when the second fails, is discarded or never starts", async () => {
  const failed = await twoTries();
  finish(failed.world, "failure");
  assert.equal((await getRun(failed.deps, "u", SECOND)).state, "failed");
  assert.deepEqual(failed.state(), ["staged", "failed"]);

  const given = await twoTries();
  finish(given.world);
  await getRun(given.deps, "u", SECOND);
  await discardRun(given.deps, "u", SECOND);
  assert.deepEqual([given.state(), given.world.branches[STAGING]], [["staged", "discarded"], "b2"]);

  const refused = await reported();
  refused.world.startError = new GitHubError("no", 500);
  await assert.rejects(startRun(refused.deps, "u", PR, { ...body, requestKey: SECOND, another: true }), { code: "github_error" });
  assert.deepEqual(refused.state(), ["staged", "failed"]);
});

test("the try that waits can be discarded alone, and a follow-up on the other leaves it waiting", async () => {
  const { deps, world, state } = await twoTries();
  finish(world);
  await getRun(deps, "u", SECOND);
  world.id = "77777777-7777-4777-8777-777777777777";
  await startRun(deps, "u", PR, { instruction: "shorter", requestKey: world.id, follows: SECOND });
  assert.deepEqual(state(), ["aside", "replaced", "queued"]);
  await discardRun(deps, "u", world.id);
  assert.deepEqual(state(), ["aside", "staged", "discarded"], "the follow-up gives back what it was built on, not the other try");
  await discardRun(deps, "u", ID);
  assert.deepEqual([state(), world.branches[STAGING]], [["discarded", "staged", "discarded"], undefined]);
});

test("another try needs a finished change on a branch that hasn't moved, and there are never three", async () => {
  const fresh = setup();
  const another = { ...body, requestKey: SECOND, another: true };
  await assert.rejects(startRun(fresh.deps, "u", PR, another), { code: "invalid_request" });
  const { deps, world, state } = await twoTries();
  finish(world);
  await getRun(deps, "u", SECOND);
  await assert.rejects(startRun(deps, "u", PR, { ...another, requestKey: "77777777-7777-4777-8777-777777777777" }), { code: "run_active" });
  assert.deepEqual(state(), ["aside", "staged"]);
  await assert.rejects(startRun(deps, "u", PR, { ...another, requestKey: "77777777-7777-4777-8777-777777777777", mode: "ask" }), { code: "invalid_request" });
  const moved = await reported();
  moved.world.branches.fix = "zz";
  await assert.rejects(startRun(moved.deps, "u", PR, another), { code: "branch_moved" });
  assert.deepEqual(moved.state(), ["staged"]);
});

test("another agent needs its own key and a workflow that knows it, and is remembered with the run", async () => {
  const { deps, world, rows } = setup();
  const start = (agent: unknown) => startRun(deps, "u", PR, { instruction: "Fix it", requestKey: KEY, agent });
  await assert.rejects(start("gpt"), /agent must be/);
  world.workflow = `# prpocket-workflow: 7\n${WORKFLOW}`;
  world.secrets = ["OPENAI_API_KEY"];
  await assert.rejects(start("codex"), /Codex needs the newer PRPocket workflow.*Update|Codex needs the newer PRPocket workflow/);
  world.workflow = `# ${WORKFLOW_VERSION}\n${WORKFLOW}`;
  await assert.rejects(start("gemini"), /Save GEMINI_API_KEY/);
  assert.equal(rows.length, 0);

  const run = await start("codex");
  assert.equal(run.agent, "codex");
  assert.equal(world.inputs.agent, "codex");
  world.run = { status: "completed", conclusion: "failure", url: "https://github.com/x" };
  world.note = "The task is unclear.";
  const failed = await getRun(deps, "u", run.id);
  assert.deepEqual([failed.state, failed.reason], ["failed", "Codex said: The task is unclear."]);
});

test("a run by Claude names no agent, which older workflows would refuse", async () => {
  const { deps, world } = setup();
  const run = await startRun(deps, "u", PR, { instruction: "Fix it", requestKey: KEY, agent: "claude" });
  assert.equal("agent" in run, false);
  assert.equal("agent" in world.inputs, false);
});

const [ONE, TWO] = ["44444444-4444-4444-8444-444444444444", "55555555-5555-4555-8555-555555555555"];
const withPictures = () => {
  const all = setup();
  all.world.workflow = `# ${WORKFLOW_VERSION}\n${WORKFLOW}`;
  all.world.pictures = { [ONE]: null, [TWO]: null };
  return all;
};
const pictured = { ...body, references: [ONE, TWO] };

test("pictures go along as a number, and are deleted once the run ended", async () => {
  const { deps, world, stage } = withPictures();
  assert.equal((await startRun(deps, "u", PR, pictured)).references, 2);
  assert.equal(world.inputs.references, "2");
  assert.ok(!JSON.stringify(world.inputs).includes(ONE));
  world.run = { status: "in_progress", conclusion: null, url: "u" };
  await getRun(deps, "u", ID);
  assert.deepEqual(world.pictures, { [ONE]: ID, [TWO]: ID });
  stage();
  assert.equal((await getRun(deps, "u", ID)).references, 2, "the user still sees that there were some");
  assert.deepEqual(world.pictures, {});
});

test("pictures are deleted when the run fails, never starts or is discarded", async () => {
  for (const end of ["fails", "never", "discarded"]) {
    const { deps, world, later } = withPictures();
    await startRun(deps, "u", PR, pictured);
    if (end === "fails") world.run = { status: "completed", conclusion: "failure", url: "u" };
    if (end === "never") later(31 * 60_000);
    const { state } = end === "discarded" ? await discardRun(deps, "u", ID) : await getRun(deps, "u", ID);
    assert.equal(state, end === "discarded" ? "discarded" : "failed");
    assert.deepEqual(world.pictures, {}, end);
  }
});

test("a run starts with all of its pictures or not at all, and they can be used again", async () => {
  const gone = withPictures();
  delete gone.world.pictures[TWO];
  await assert.rejects(startRun(gone.deps, "u", PR, pictured), { code: "invalid_request", message: /Add them again/ });
  assert.equal(gone.world.started, 0);
  assert.deepEqual(gone.world.pictures, { [ONE]: null });
  assert.equal(gone.rows[0].state, "failed");

  const refused = withPictures();
  refused.world.startError = new GitHubError("down", 502);
  await assert.rejects(startRun(refused.deps, "u", PR, pictured), { code: "github_error" });
  assert.deepEqual(refused.world.pictures, { [ONE]: null, [TWO]: null });
});

test("pictures need the newer workflow, a pull request of the user's own, and sensible ids", async () => {
  const old = withPictures();
  old.world.workflow = `# prpocket-workflow: 8\n${WORKFLOW}`;
  await assert.rejects(startRun(old.deps, "u", PR, pictured), { code: "setup_incomplete", message: /Adding pictures needs the newer/ });
  assert.equal((await startRun(old.deps, "u", PR, body)).references, undefined, "without them it still runs");
  assert.ok(!("references" in old.world.inputs));

  const others = withPictures();
  others.world.role = "reviewer";
  await assert.rejects(startRun(others.deps, "u", PR, { ...pictured, mode: "ask" }), { code: "invalid_request" });

  const id = (n: number) => `44444444-4444-4444-8444-${String(n).padStart(12, "0")}`;
  for (const references of ["x", [1], ["nope"], [ONE, ONE], Array.from({ length: 15 }, (_, n) => id(n))]) {
    await assert.rejects(startRun(others.deps, "u", PR, { ...body, references }), { code: "invalid_request" });
  }
  assert.equal(others.world.started, 0);
});
