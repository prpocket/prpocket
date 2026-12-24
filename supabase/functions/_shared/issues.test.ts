import { test } from "node:test";
import assert from "node:assert/strict";
import { WORKFLOW_VERSION } from "../../../packages/agents/src/workflow.ts";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { ApiError } from "./errors.ts";
import type { Jira } from "./jira.ts";
import { answerIssue } from "./triage.ts";
import { branchNameFor, forgetIssue, getIssue, type IssueBranch, type IssueDeps, type IssueRow, issueRoute, openIssue, similarIssues, startedView } from "./issues.ts";
import { ACTIVE, confirmRun, getDiff, getRun, startIssueRun, startRun, type RunDeps, type RunRow, type RunStore } from "./runs.ts";

const ISSUE = "44444444-4444-4444-8444-444444444444";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const me = { id: "u", login: "me" };
const code = (c: string) => (e: unknown) => e instanceof ApiError && e.code === c;
const NAME = "issue-12-dark-mode";

function world() {
  const rows: RunRow[] = [];
  const issue: IssueRow = { id: ISSUE, owner: "up", repo: "app", number: 12, title: "Dark mode", url: "u", branch: null };
  const state = {
    // "up:" is the project, "me:" the fork.
    branches: { "up:dev": "d1", "me:main": "m1" } as Record<string, string>,
    fork: { owner: "me", repo: "app" } as null | { owner: string; repo: string },
    outdated: false,
    createFails: null as Error | null,
    /** The other start got there first. */
    madeMeanwhile: false,
    moveFails: null as Error | null,
    startFails: null as Error | null,
    setupFails: null as Error | null,
    inputs: [] as Record<string, string>[],
    finished: false,
    template: false,
    isPrivate: false,
    removed: false,
    next: 1,
  };
  const at = (h: { owner: string; branch: string }) => `${h.owner}:${h.branch}`;
  const store: RunStore = {
    async create(_u, run) {
      if (rows.some((r) => r.requestKey === run.requestKey)) return "duplicate";
      if (rows.some((r) => r.prId === run.prId && r.mode === run.mode && ACTIVE.includes(r.state))) return "active";
      rows.push({ ...run, handle: null, state: "queued", stagedSha: null, reason: null, note: null, logUrl: null });
      return "created";
    },
    byRequestKey: async (_u, key) => rows.find((r) => r.requestKey === key) ?? null,
    get: async (_u, run) => rows.find((r) => r.id === run) ?? null,
    update: async (_u, run, patch) => void Object.assign(rows.find((r) => r.id === run)!, patch),
    async move(_u, run, from, to) {
      const row = rows.find((r) => r.id === run && r.state === from);
      if (row) row.state = to;
      return row !== undefined;
    },
    latestFor: async (_u, prId, mode) => rows.filter((r) => r.prId === prId && r.mode === mode).at(-1) ?? null,
    activeFor: async () => [],
    asideFor: async (_u, prId) => rows.findLast((r) => r.prId === prId && r.state === "aside") ?? null,
  };
  const github = {
    getLogin: async () => "me",
    findFork: async () => state.fork,
    getDefaultBranch: async (owner: string) => (owner === "up" ? "dev" : "main"),
    getBranchSha: async (h: { owner: string; branch: string }) => state.branches[at(h)] ?? null,
    createBranch: async (h: { owner: string; branch: string }, sha: string) => {
      if (state.madeMeanwhile) state.branches[at(h)] = sha;
      if (state.createFails) throw state.createFails;
      assert.equal(h.owner, "me", "never in the original project");
      state.branches[at(h)] = sha;
    },
    fastForwardBranch: async (h: { owner: string; branch: string }, sha: string) => {
      if (state.moveFails) throw state.moveFails;
      state.branches[at(h)] = sha;
    },
    deleteBranch: async (h: { owner: string; branch: string }, sha: string) => state.branches[at(h)] === sha && delete state.branches[at(h)],
    getFile: async () => `${state.outdated ? "" : `# ${WORKFLOW_VERSION}\n`}git switch -c "prpocket/fix-\${{ inputs.request_id }}"\n          persist-credentials: false\n`,
    getWorkflowState: async () => {
      if (state.setupFails) throw state.setupFails;
      return "active";
    },
    listSecretNames: async () => ["CLAUDE_CODE_OAUTH_TOKEN"],
    startWorkflow: async ({ owner, inputs }: { owner: string; inputs: Record<string, string> }) => {
      assert.equal(owner, "me");
      if (state.startFails) throw state.startFails;
      state.inputs.push(inputs);
    },
    findWorkflowRun: async () => (state.finished ? { id: 1, status: "completed", conclusion: "success", url: "log" } : null),
    getRunNote: async () => "SUMMARY: Done",
    getRunError: async () => null,
    treeOf: async () => null,
    commitAsUser: async (_h: unknown, base: string, staged: string) => `own:${base}:${staged}`,
    commitsSince: async () => [{ sha: "c1", tree: "t", parents: ["d1"], message: "m" }],
    compare: async () => ({ truncated: false, files: [{ path: "a.js", additions: 1, deletions: 0, status: "modified", patch: "+x" }] }),
    findMentions: async () => [],
    findGuides: async () => ({ guide: null, template: state.template ? { owner: "up", repo: "app", path: "t", url: "u" } : null }),
    getIssue: async () => ({ ...issue, isPrivate: state.isPrivate, open: true, canTriage: false, canClose: false, body: "b", author: "ann", createdAt: "2026-12-01T00:00:00Z", labels: [], assignees: [], pulls: [], comments: [], totalComments: 0, defaultBranch: "dev" }),
  };
  const issues = {
    get: async (user: string, row: string) => (user === "u" && row === ISSUE ? { ...issue } : null),
    setBranch: async (_u: string, _i: string, branch: IssueBranch) => void (issue.branch = branch),
    started: async () => [],
    visit: async () => ISSUE,
    remove: async () => void (state.removed = true),
  };
  const deps: RunDeps = { store, pr: async () => null, anyPr: async () => null, github: async () => github as never, references: { bind: async () => true, release: async () => undefined, drop: async () => undefined }, now: () => Date.parse("2026-12-22T10:00:00Z"), newId: () => id(state.next++) };
  const jira = { getTicket: async () => ({ key: "WEB-12", url: issue.url, title: "Dark mode", state: "todo", createdAt: "2026-12-01T00:00:00Z", body: "b", author: "Hubot", comments: [], totalComments: 0 }) } as unknown as Jira;
  const issueDeps: IssueDeps = { store: issues, runs: store, github: async () => github as never, jira };
  let keys = 100;
  const start = (more: object = {}) => startIssueRun(deps, issues, "u", ISSUE, { instruction: "Solve it", requestKey: id(keys++), ...more });
  const finish = async (run: string, sha = "c1") => {
    state.branches[`me:prpocket/fix-${run}`] = sha;
    state.finished = true;
    const view = await getRun(deps, "u", run);
    state.finished = false;
    return view;
  };
  return { state, issue, rows, deps, issueDeps, start, finish };
}

test("an issue is solved on a new branch from the project's latest code, and pushed only when confirmed", async () => {
  const { state, issue, deps, issueDeps, start, finish } = world();
  const run = await start();
  assert.deepEqual([run.issue, run.prId, run.mode], ["up/app#12", ISSUE, "change"]);
  assert.equal(state.branches[`me:${NAME}`], "d1");
  assert.deepEqual(issue.branch, { owner: "me", repo: "app", branch: NAME, baseSha: "d1" });
  assert.deepEqual([state.inputs[0].branch, state.inputs[0].instruction], [NAME, "Solve it"]);

  assert.equal((await finish(run.id)).state, "staged");
  assert.equal((await getIssue(issueDeps, me, ISSUE)).openUrl, undefined, "nothing was pushed yet");
  assert.equal((await getDiff(deps, "u", run.id)).files.length, 1);
  assert.equal((await confirmRun(deps, "u", run.id, { stagedSha: "c1" })).state, "confirmed");
  assert.equal(state.branches[`me:${NAME}`], "own:d1:c1");
  const { openUrl, branch } = await getIssue(issueDeps, me, ISSUE);
  assert.equal(branch, NAME);
  assert.equal(openUrl, `https://github.com/up/app/compare/dev...me:${NAME}?expand=1&title=Dark+mode&body=Fixes+%2312`);
  state.template = true;
  assert.ok(!(await getIssue(issueDeps, me, ISSUE)).openUrl!.includes("body="), "the project's own template is kept");
});

test("a Jira ticket is solved the same way, under its key, and nothing is written to Jira", async () => {
  const { state, issue, deps, issueDeps, start, finish } = world();
  Object.assign(issue, { number: null, ticket: "notes.atlassian.net/WEB-12", url: "https://notes.atlassian.net/browse/WEB-12" });
  const run = await start();
  assert.equal(run.issue, "up/app WEB-12");
  assert.equal(issue.branch!.branch, "WEB-12-dark-mode");
  await finish(run.id);
  await confirmRun(deps, "u", run.id, { stagedSha: "c1" });
  const view = await getIssue(issueDeps, me, ISSUE);
  assert.deepEqual([view.number, view.ticket?.key, view.branch], [12, "WEB-12", "WEB-12-dark-mode"]);
  assert.equal(view.openUrl, "https://github.com/up/app/compare/dev...me:WEB-12-dark-mode?expand=1&title=WEB-12%3A+Dark+mode&body=https%3A%2F%2Fnotes.atlassian.net%2Fbrowse%2FWEB-12");
  state.template = true;
  assert.ok(!(await getIssue(issueDeps, me, ISSUE)).openUrl!.includes("body="));
  await assert.rejects(answerIssue({ issues: { get: async () => issue }, github: async () => assert.fail() }, me, ISSUE, { body: "Hi" }), code("invalid_request"));
  assert.deepEqual(startedView(issue), { id: ISSUE, owner: "up", repo: "app", number: 12, ticket: "WEB-12", title: "Dark mode", url: issue.url });
});

test("an unused branch follows the project, a used one is left where it is", async () => {
  const { state, issue, start, finish, deps } = world();
  state.startFails = new GitHubError("busy", 500);
  await assert.rejects(start(), code("github_error"));
  state.startFails = null;
  state.branches["up:dev"] = "d2";
  const run = await start();
  assert.deepEqual([state.branches[`me:${NAME}`], issue.branch!.baseSha], ["d2", "d2"]);
  await finish(run.id);
  await confirmRun(deps, "u", run.id, { stagedSha: "c1" });
  state.branches["up:dev"] = "d3";
  await start();
  assert.equal(state.branches[`me:${NAME}`], "own:d2:c1");
});

test("a branch that can't be brought up to date is used as it is", async () => {
  const { state, issue, start } = world();
  state.startFails = new GitHubError("busy", 500);
  await assert.rejects(start(), code("github_error"));
  state.startFails = null;
  state.branches["up:dev"] = "rewritten";
  state.moveFails = new GitHubError("Update is not a fast forward", 422);
  const run = await start();
  assert.equal(run.state, "queued");
  assert.deepEqual([state.branches[`me:${NAME}`], issue.branch!.baseSha], ["d1", "d1"]);
});

test("two starts at the same moment share one branch", async () => {
  const { state, issue, start } = world();
  state.createFails = new GitHubError("Reference already exists", 422);
  state.madeMeanwhile = true;
  assert.equal((await start()).state, "queued");
  assert.deepEqual(issue.branch, { owner: "me", repo: "app", branch: NAME, baseSha: "d1" });
});

test("a question or a refused start never moves a branch that a finished change waits on", async () => {
  const { state, deps, start, finish } = world();
  const run = await start();
  await finish(run.id);
  state.branches["up:dev"] = "d2";
  await start({ mode: "ask" });
  await assert.rejects(start(), code("run_active"));
  assert.equal(state.branches[`me:${NAME}`], "d1");
  assert.equal((await confirmRun(deps, "u", run.id, { stagedSha: "c1" })).state, "confirmed");
});

test("another try starts from the same code, even when the project moved on, so either can be pushed", async () => {
  const { state, deps, start, finish } = world();
  const first = await start();
  await finish(first.id);
  state.branches["up:dev"] = "d2";
  const second = await start({ another: true });
  assert.equal(state.branches[`me:${NAME}`], "d1");
  assert.equal((await finish(second.id, "c2")).other?.id, first.id);
  assert.equal((await confirmRun(deps, "u", second.id, { stagedSha: "c2" })).state, "confirmed");
  assert.equal(state.branches[`me:prpocket/fix-${first.id}`], undefined);
});

test("a follow-up continues from the finished change", async () => {
  const { state, start, finish } = world();
  const first = await start();
  await finish(first.id);
  state.branches["up:dev"] = "d2";
  const second = await start({ instruction: "Also add a test", follows: first.id });
  assert.equal(second.replaces, first.id);
  assert.equal(state.inputs[1].start, `prpocket/fix-${first.id}`);
  assert.equal(state.branches[`me:${NAME}`], "d1");
});

test("the user's own branches are left alone, and what is missing is explained", async () => {
  const { state, issue, start } = world();
  state.branches[`me:${NAME}`] = "mine";
  await start();
  assert.deepEqual([state.branches[`me:${NAME}`], issue.branch!.branch], ["mine", `${NAME}-2`]);

  const stale = world();
  stale.state.createFails = new GitHubError("Object does not exist", 422);
  await assert.rejects(stale.start(), (e: unknown) => code("setup_incomplete")(e) && /Sync fork/.test((e as Error).message));
  assert.equal(stale.issue.branch, null);

  const none = world();
  none.state.fork = null;
  await assert.rejects(none.start(), code("setup_incomplete"));
  assert.deepEqual(none.rows, []);
});

test("issues belong to their user, private ones are not opened, and runs on a PR never take an issue's id", async () => {
  const { state, deps, issueDeps, start } = world();
  await assert.rejects(getIssue(issueDeps, { id: "other", login: "x" }, ISSUE), code("not_found"));
  await assert.rejects(getIssue(issueDeps, me, "nonsense"), code("not_found"));
  await assert.rejects(startRun(deps, "u", ISSUE, { instruction: "x", requestKey: id(7) }), code("not_found"));
  state.isPrivate = true;
  await assert.rejects(openIssue(issueDeps, me, { owner: "up", repo: "app" }, 12), code("not_found"));
  state.isPrivate = false;
  assert.deepEqual(await openIssue(issueDeps, me, { owner: "up", repo: "app" }, 12), { id: ISSUE });
  await start();
  await assert.rejects(forgetIssue(issueDeps, me, ISSUE), code("run_active"));
});

test("an issue is shown when its fork's setup can't be read, but not past a limit", async () => {
  const { state, issueDeps } = world();
  state.setupFails = new GitHubError("no", 403);
  const { title, setup } = await getIssue(issueDeps, me, ISSUE);
  assert.deepEqual([title, setup.ready, setup.checks[0].status], ["Dark mode", true, "unknown"]);
  state.setupFails = new GitHubError("slow down", 403, { retryAfter: 5 });
  await assert.rejects(getIssue(issueDeps, me, ISSUE), GitHubError);
});

test("an issue is kept while Claude is still answering a question on its branch", async () => {
  const { state, rows, issueDeps, start } = world();
  await start({ mode: "ask" });
  await assert.rejects(forgetIssue(issueDeps, me, ISSUE), code("run_active"));
  assert.equal(state.branches[`me:${NAME}`], "d1");
  rows[0].state = "answered";
  await forgetIssue(issueDeps, me, ISSUE);
  assert.equal(state.removed, true);
});

test("forgetting an issue deletes its branch only while nothing was pushed to it", async () => {
  const { state, rows, issue, issueDeps, start } = world();
  await start();
  rows[0].state = "discarded";
  await forgetIssue(issueDeps, me, ISSUE);
  assert.deepEqual([state.branches[`me:${NAME}`], state.removed], [undefined, true]);
  state.branches[`me:${NAME}`] = "work";
  assert.equal(issue.branch!.baseSha, "d1");
  await forgetIssue(issueDeps, me, ISSUE);
  assert.equal(state.branches[`me:${NAME}`], "work");
});

test("branch names and routes", () => {
  assert.equal(branchNameFor(7, "  Café: don't crash!  "), "issue-7-cafe-don-t-crash");
  assert.equal(branchNameFor(7, "देखें"), "issue-7");
  assert.equal(branchNameFor("WEB-7", "[Notes] Don't crash"), "WEB-7-notes-don-t-crash");
  assert.ok(branchNameFor(7, "x".repeat(200)).length <= 48);
  const base = "https://x.test/functions/v1/issues";
  assert.deepEqual(issueRoute("GET", `${base}/a`), { name: "detail", id: "a" });
  assert.deepEqual(issueRoute("GET", `${base}/a/similar`), { name: "similar", id: "a" });
  assert.deepEqual(issueRoute("DELETE", `${base}/a`), { name: "forget", id: "a" });
  assert.deepEqual(issueRoute("POST", `${base}/a/runs`), { name: "startRun", id: "a" });
  assert.deepEqual(issueRoute("POST", `${base}/a/setup`), { name: "setup", id: "a" });
  for (const [method, path] of [["GET", ""], ["POST", "/a"], ["GET", "/a/runs"], ["POST", "/a/runs/b"]]) assert.throws(() => issueRoute(method, base + path), code("not_found"));
});

test("similar issues are for the user's own issue, and GitHub isn't asked about a ticket", async () => {
  const asked: unknown[][] = [];
  const row: IssueRow = { id: ISSUE, owner: "up", repo: "app", number: 12, title: "Dark mode", url: "u", branch: null };
  const found = { number: 3, title: "Dark mode is broken", url: "u3", state: "done" as const, at: "2026-12-01T00:00:00Z" };
  const deps = (stored: IssueRow) => ({
    store: { get: async (user: string, id: string) => (user === "u" && id === ISSUE ? stored : null) },
    github: async () => ({ findSimilar: async (...args: unknown[]) => (asked.push(args), [found]) }),
  });
  assert.deepEqual(await similarIssues(deps(row), me, ISSUE), { items: [found] });
  assert.deepEqual(await similarIssues(deps({ ...row, number: null, ticket: "jira.example.org/WEB-12" }), me, ISSUE), { items: [] });
  await assert.rejects(similarIssues(deps(row), { id: "other", login: "x" }, ISSUE), code("not_found"));
  assert.deepEqual(asked, [["up", "app", 12, "Dark mode"]]);
});
