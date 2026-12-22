import assert from "node:assert/strict";
import { test } from "node:test";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { ACTIVE, confirmRun, discardRun, getDiff, getRun, startRun, type RunDeps, type RunRow, type RunStore } from "./runs.ts";

const PR = "11111111-1111-4111-8111-111111111111";
const KEY = "22222222-2222-4222-8222-222222222222";
const ID = "33333333-3333-4333-8333-333333333333";
const WORKFLOW = 'git switch -c "prpocket/fix-${{ inputs.request_id }}"\n          persist-credentials: false\n';

function setup() {
  const rows: (RunRow & { user: string })[] = [];
  const store: RunStore = {
    async create(user, run) {
      if (rows.some((r) => r.user === user && r.requestKey === run.requestKey)) return "duplicate";
      if (rows.some((r) => r.user === user && r.prId === run.prId && ACTIVE.includes(r.state))) return "active";
      rows.push({ ...run, user, handle: null, state: "queued", stagedSha: null, reason: null, logUrl: null });
      return "created";
    },
    byRequestKey: async (user, key) => rows.find((r) => r.user === user && r.requestKey === key) ?? null,
    get: async (user, id) => rows.find((r) => r.user === user && r.id === id) ?? null,
    update: async (user, id, patch) => void Object.assign(rows.find((r) => r.user === user && r.id === id)!, patch),
    latestFor: async () => null,
    activeFor: async () => [],
  };
  const branches: Record<string, string> = { fix: "a1" };
  const world = {
    branches,
    started: 0,
    run: null as null | { status: string; conclusion: string | null; url: string },
    secrets: ["CLAUDE_CODE_OAUTH_TOKEN"],
    startError: null as null | Error,
    note: null as null | string,
    merged: null as null | string,
    inProject: true,
    compared: {} as Record<string, unknown[]>,
    failures: null as null | { name: string; error: string | null }[],
  };
  const github = {
    getPull: async () => ({ open: true, baseBranch: "dev", head: { owner: "me", repo: "r", branch: "fix" } }),
    getFile: async () => WORKFLOW,
    getWorkflowState: async () => "active",
    listSecretNames: async () => world.secrets,
    getDefaultBranch: async () => "main",
    getBranchSha: async ({ branch }: { branch: string }) => branches[branch] ?? null,
    startWorkflow: async () => {
      if (world.startError) throw world.startError;
      world.started++;
    },
    findWorkflowRun: async () => world.run,
    getRunNote: async () => world.note,
    getFailures: async () => {
      if (world.failures === null) throw new GitHubError("no", 502);
      return world.failures;
    },
    getRunSteps: async () => [{ name: "Set up job", status: "in_progress", conclusion: null, startedAt: "2026-12-22T10:00:00Z", completedAt: null }],
    fastForwardBranch: async ({ branch }: { branch: string }, sha: string) => void (branches[branch] = sha),
    commitAsUser: async (_head: unknown, base: string, staged: string) => `own:${base}:${staged}`,
    commitsSince: async () => [{ sha: "b2", tree: "t", parents: world.merged ? ["a1", world.merged] : ["a1"], message: "m" }],
    contains: async () => world.inProject,
    compare: async (_owner: string, _repo: string, base: string, tip: string) => ({
      truncated: false,
      files: world.compared[`${base}...${tip}`] ?? [{ path: "a.js", additions: 1, deletions: 0, status: "modified", sha: "s", patch: "+x" }],
    }),
  };
  let now = Date.parse("2026-12-22T10:00:00Z");
  const deps: RunDeps = {
    store,
    pr: async (user) => (user === "u" ? { owner: "up", repo: "r", number: 1 } : null),
    github: async () => github as never,
    now: () => now,
    newId: () => ID,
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
  assert.equal((await getDiff(deps, "u", ID)).files[0].patch, "+x");
  await assert.rejects(confirmRun(deps, "u", ID, { stagedSha: "other" }), { code: "staged_changed" });
  assert.equal((await confirmRun(deps, "u", ID, { stagedSha: "b2" })).state, "confirmed");
  assert.equal(world.branches.fix, "own:a1:b2", "the user's own commit, not Claude's");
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
