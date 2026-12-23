import assert from "node:assert/strict";
import { test } from "node:test";
import { WORKFLOW_VERSION } from "../../../packages/agents/src/workflow.ts";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { AuthError } from "./auth.ts";
import type { IssueRow } from "./issues.ts";
import type { NewsEntry } from "./news.ts";
import { ACTIVE, confirmRun, discardRun, getRun, type RunDeps, type RunRow, type RunStore, startRun } from "./runs.ts";
import type { TeamRow } from "./team.ts";
import { advance, approvePlan, deleteTeam, getTeam, listTeams, startTeam, stopTeam, type TeamDeps, type TeamStore, teamRoute, tryAgain } from "./team-work.ts";

const id = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const PR = id(1);
const ISSUE = id(2);
const KEY = id(3);
const WORKFLOW = `# ${WORKFLOW_VERSION}\n git switch -c "prpocket/fix-\${{ inputs.request_id }}"\n          persist-credentials: false\n`;
const sha = (n: number) => String(n).padStart(40, "0");

function setup() {
  const runs: (RunRow & { user: string })[] = [];
  const teams: (TeamRow & { user: string })[] = [];
  const store: RunStore = {
    async create(user, run) {
      if (runs.some((r) => r.user === user && r.requestKey === run.requestKey)) return "duplicate";
      if (runs.some((r) => r.user === user && r.prId === run.prId && r.mode === run.mode && ACTIVE.includes(r.state))) return "active";
      runs.push({ ...run, user, handle: null, state: "queued", stagedSha: null, reason: null, note: null, logUrl: null });
      return "created";
    },
    byRequestKey: async (user, key) => structuredClone(runs.find((r) => r.user === user && r.requestKey === key) ?? null),
    get: async (user, of) => structuredClone(runs.find((r) => r.user === user && r.id === of) ?? null),
    async update(user, of, patch) {
      const row = runs.find((r) => r.user === user && r.id === of)!;
      if (ACTIVE.includes(row.state)) Object.assign(row, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
    },
    async move(user, of, from, to) {
      const row = runs.find((r) => r.user === user && r.id === of && r.state === from);
      if (row) row.state = to;
      return row !== undefined;
    },
    async latestFor(user, prId, mode) {
      const all = runs.filter((r) => r.user === user && r.prId === prId && r.mode === mode);
      return all.findLast((r) => ACTIVE.includes(r.state)) ?? all.at(-1) ?? null;
    },
    asideFor: async () => null,
    activeFor: async (user, ids) => runs.filter((r) => r.user === user && ids.includes(r.prId) && r.mode === "change" && ACTIVE.includes(r.state)),
  };
  /** The pictures on the server: the team they belong to, and the run that may fetch them. */
  const pictures: Record<string, { team: string | null; run: string | null }> = {};
  const lent = (team: string) => Object.values(pictures).filter((p) => p.team === team);
  const teamStore: TeamStore = {
    async create(user, team) {
      if (teams.some((t) => t.user === user && t.requestKey === team.requestKey)) return "duplicate";
      if (teams.some((t) => t.user === user && t.workId === team.workId && t.step !== "done" && t.step !== "stopped")) return "active";
      teams.push({ ...structuredClone(team), user });
      return "created";
    },
    byRequestKey: async (user, key) => structuredClone(teams.find((t) => t.user === user && t.requestKey === key) ?? null),
    get: async (user, of) => structuredClone(teams.find((t) => t.user === user && t.id === of) ?? null),
    async update(user, of, version, patch) {
      const row = teams.find((t) => t.user === user && t.id === of && t.version === version);
      if (!row) return null;
      Object.assign(row, structuredClone(patch), { version: version + 1 });
      return structuredClone(row);
    },
    list: async (user) => teams.filter((t) => t.user === user),
    runs: async (user, of) => structuredClone(runs.filter((r) => r.user === user && r.teamId === of)),
    async remove(user, of) {
      teams.splice(teams.findIndex((t) => t.user === user && t.id === of), 1);
      for (const run of runs.filter((r) => r.teamId === of)) runs.splice(runs.indexOf(run), 1);
    },
    async takePictures(_user, of, ids) {
      const free = ids.filter((p) => pictures[p]?.team === null);
      for (const p of free) pictures[p].team = of;
      return free.length === ids.length;
    },
    countPictures: async (_user, of) => lent(of).length,
    lendPictures: async (_user, of, run) => lent(of).map((p) => (p.run = run)).length,
    dropPictures: async (_user, of) => void Object.keys(pictures).forEach((p) => pictures[p].team === of && delete pictures[p]),
  };
  const branches: Record<string, string> = { fix: sha(1), main: sha(9) };
  /** How each run on GitHub stands, by its title. */
  const github: Record<string, { status: string; conclusion: string | null; note?: string; check?: string }> = {};
  const world = {
    started: [] as Record<string, string>[],
    workflow: WORKFLOW,
    secrets: ["CLAUDE_CODE_OAUTH_TOKEN", "OPENAI_API_KEY"],
    startError: null as Error | null,
    onStart: null as null | (() => Promise<unknown>),
    signedOut: false,
    timer: 0,
  };
  const client = {
    getPull: async () => ({ open: true, title: "Fix dates", headSha: branches.fix, baseBranch: "dev", head: { owner: "me", repo: "notes-app", branch: "fix" } }),
    getLogin: async () => "me",
    findFork: async () => ({ owner: "me", repo: "notes-app" }),
    getFile: async () => world.workflow,
    getWorkflowState: async () => "active",
    listSecretNames: async () => world.secrets,
    getDefaultBranch: async () => "main",
    getBranchSha: async ({ branch }: { branch: string }) => branches[branch] ?? null,
    createBranch: async ({ branch }: { branch: string }, from: string) => void (branches[branch] = from),
    getIssue: async () => ({ defaultBranch: "main" }),
    startWorkflow: async ({ inputs }: { inputs: Record<string, string> }) => {
      if (world.startError) throw world.startError;
      await world.onStart?.();
      world.started.push(inputs);
      github[`PRPocket ${inputs.request_id}`] = { status: "in_progress", conclusion: null };
    },
    findWorkflowRun: async ({ title }: { title: string }) => (github[title] ? { ...github[title], id: title, url: "https://github.com/me/notes-app/actions/runs/1" } : null),
    getRunSteps: async () => [],
    getRunNote: async (_o: string, _r: string, run: string, title?: string) => (title ? github[run].check : github[run].note) ?? null,
    treeOf: async () => null,
    deleteBranch: async () => undefined,
    commitAsUser: async () => sha(500),
    fastForwardBranch: async ({ branch }: { branch: string }, to: string) => void (branches[branch] = to),
  };
  let now = Date.parse("2026-12-23T10:00:00Z");
  let ids = 100;
  const news: NewsEntry[] = [];
  const newsStore = { add: async (_user: string, entries: NewsEntry[]) => void news.push(...entries.filter((e) => !news.some((n) => n.key === e.key))) } as never;
  const issues: IssueRow[] = [{ id: ISSUE, owner: "octocat", repo: "notes-app", number: 12, title: "Dates are wrong", url: "u", branch: null }];
  const runDeps: RunDeps = {
    store, news: newsStore,
    pr: async (user, of) => (user === "u" && of === PR ? { owner: "octocat", repo: "notes-app", number: 7 } : null),
    anyPr: async (user, of) => (user === "u" && of === PR ? { owner: "octocat", repo: "notes-app", number: 7, role: "author" } : null),
    github: async () => {
      if (world.signedOut) throw new AuthError("unauthenticated", "sign in again");
      return client as never;
    },
    references: { bind: async () => false, release: async () => undefined, drop: async () => assert.fail("a team drops its own") },
    now: () => now,
    newId: () => id(ids++),
  };
  const deps: TeamDeps = {
    store: teamStore, runs: runDeps, news: newsStore,
    issues: { get: async (user, of) => (user === "u" ? (issues.find((i) => i.id === of) ?? null) : null), setBranch: async (_user, of, branch) => void (issues.find((i) => i.id === of)!.branch = branch) },
    pull: async (user, of) => (user === "u" && of === PR ? { owner: "octocat", repo: "notes-app", number: 7, title: "Fix dates" } : null),
    followers: async (user, of) => runs.filter((r) => r.user === user && r.follows === of && r.mode === "change"),
    wakeTimer: async () => void world.timer++,
    now: () => now,
    newId: () => id(ids++),
  };
  let commits = 10;
  /** The newest run on GitHub ends. */
  const finish = (note: string, check?: "passed" | "failed" | "failed-before", output = "1 test failed") => {
    const run = world.started.at(-1)!;
    const commit = sha(commits++);
    if (run.mode === "checked") branches[`prpocket/fix-${run.request_id}`] = commit;
    github[`PRPocket ${run.request_id}`] = { status: "completed", conclusion: "success", note, ...(check ? { check: `${check} ${commit}\n${output}` } : {}) };
  };
  const breakDown = () => (github[`PRPocket ${world.started.at(-1)!.request_id}`] = { status: "completed", conclusion: "failure", note: "I can't do that." });
  return { deps, world, runs, teams, news, pictures, branches, finish, breakDown, later: (ms: number) => (now += ms) };
}

const body = { prId: PR, instruction: "Keep the date", requestKey: KEY, helpers: { planner: "claude", coder: "claude", reviewer: "codex" } };
const READY = "VERDICT: ready\nI read the change.";
const FIX = "VERDICT: fix\nFIX: a.ts drops the time zone";

/** A team whose Coder is at work. */
async function coding(more: object = {}) {
  const all = setup();
  const { id: of } = await startTeam(all.deps, "u", { ...body, ...more, helpers: { ...body.helpers, planner: null } });
  return { ...all, of, look: () => getTeam(all.deps, "u", of) };
}

test("a whole team: plan, approval, a broken check, a review with a point, and a change that is ready to read", async () => {
  const { deps, world, finish, news, branches, runs } = setup();
  const started = await startTeam(deps, "u", body);
  assert.deepEqual([started.state, started.role, started.about.title], ["working", "planner", "Fix dates"]);
  assert.equal(world.started[0].mode, "ask");
  assert.equal(world.timer, 1);
  const look = () => getTeam(deps, "u", started.id);
  finish("1. Keep the zone\n2. Test it");
  const planned = await look();
  assert.deepEqual([planned.state, planned.plan], ["plan", "1. Keep the zone\n2. Test it"]);
  assert.equal((await look()).state, "plan");
  assert.equal(world.started.length, 1, "nothing goes on without the user");

  const approved = await approvePlan(deps, "u", started.id, { plan: "1. Keep the zone\n2. Add two tests\u200b" });
  assert.deepEqual([approved.state, approved.role, approved.plan], ["working", "coder", "1. Keep the zone\n2. Add two tests"]);
  assert.equal(world.started[1].mode, "checked");
  assert.match(world.started[1].instruction, /^Keep the date\n[\s\S]*^> 2\. Add two tests$/m);

  finish("SUMMARY: Kept it", "failed", "expected 1 to be 2");
  const broken = await look();
  assert.deepEqual([broken.role, broken.because, broken.rounds, broken.tasks[1].check?.state], ["coder", "check", 1, "failed"]);
  assert.match(world.started[2].instruction, /^> expected 1 to be 2$/m);
  assert.equal(world.started[2].start, `prpocket/fix-${world.started[1].request_id}`, "it goes on from the change");

  finish("SUMMARY: Fixed the test", "passed");
  await look();
  assert.deepEqual([world.started[3].mode, world.started[3].agent, world.started[3].start], ["ask", "codex", `prpocket/fix-${world.started[2].request_id}`]);
  assert.match(world.started[3].instruction, /It passed\.[\s\S]*\.prpocket\/last-change\.diff shows exactly that change/);
  finish(FIX);
  assert.deepEqual([(await look()).because, world.started.length], ["review", 5]);
  assert.match(world.started[4].instruction, /^> - a\.ts drops the time zone$/m);
  finish("SUMMARY: Kept the zone too", "passed");
  await look();
  finish(READY);
  const done = await look();
  assert.deepEqual([done.state, done.why, done.rounds, done.change?.state, world.started.length], ["done", "ready", 2, "staged", 6]);
  assert.deepEqual(done.tasks.map((t) => [t.role, t.state]), [["planner", "done"], ["coder", "done"], ["coder", "done"], ["reviewer", "done"], ["coder", "done"], ["reviewer", "done"]]);
  assert.deepEqual([done.tasks[3].verdict, done.tasks[5].said], [{ ready: false, points: ["a.ts drops the time zone"] }, "I read the change."]);
  assert.equal(branches.fix, sha(1), "a team never pushes");
  assert.deepEqual(news.map((n) => n.kind), ["team_plan", "team_done"], "only what needs the user, and nothing about single runs");
  assert.ok(runs.every((r) => r.teamId === started.id));
  assert.equal((await confirmRun(deps.runs, "u", done.change!.runId, { stagedSha: runs[4].stagedSha })).state, "confirmed");
  assert.equal((await look()).change?.state, "confirmed");
});

test("after two rounds it stops and shows what is left", async () => {
  const { world, finish, look } = await coding();
  for (const round of [1, 2]) {
    finish("SUMMARY: x", "failed");
    assert.equal((await look()).rounds, round);
  }
  finish("SUMMARY: x", "failed");
  const open = await look();
  assert.deepEqual([open.state, open.why, open.change?.state, world.started.length], ["done", "open", "staged", 3]);
  finish("SUMMARY: x", "passed");
  await look();
  assert.equal(world.started.length, 3, "over is over");
});

test("the app, the timer and a second phone at once do each step once", async () => {
  const { deps, world, finish, of, news } = await coding();
  const crowd = () => Promise.all(Array.from({ length: 8 }, () => advance(deps, "u", of)));
  finish("SUMMARY: x", "failed");
  await crowd();
  assert.equal(world.started.length, 2);
  finish("SUMMARY: x", "passed");
  await crowd();
  await crowd();
  assert.equal(world.started.length, 3);
  finish(READY);
  const all = await crowd();
  assert.equal(all.filter((a) => a.moved === "team_done").length, 1, "one of them tells the phone");
  assert.equal(news.length, 1);
});

test("the same request twice, and a plan approved twice, start one of each", async () => {
  const { deps, world, finish, teams } = setup();
  const [a, b] = await Promise.all([startTeam(deps, "u", body), startTeam(deps, "u", body)]);
  assert.deepEqual([a.id === b.id, teams.length, world.started.length], [true, 1, 1]);
  finish("1. Do it");
  await getTeam(deps, "u", a.id);
  await Promise.all([approvePlan(deps, "u", a.id, {}), approvePlan(deps, "u", a.id, {})]);
  assert.equal(world.started.length, 2);
});

test("a start that was cut short is made up for, but not while it may still go on", async () => {
  const { deps, world, teams, runs, of, later } = await coding();
  // As if the function had died right after it claimed the step.
  runs.length = 0;
  world.started.length = 0;
  teams[0].tasks[0].launchedAt = new Date(deps.now()).toISOString();
  await advance(deps, "u", of);
  assert.equal(world.started.length, 0);
  later(3 * 60_000);
  await advance(deps, "u", of);
  assert.deepEqual([world.started.length, runs[0].requestKey], [1, teams[0].tasks[0].key]);
});

test("a step that can't start pauses the team with the reason, and trying again goes on from there", async () => {
  const { deps, world, finish, look, of, news } = await coding();
  finish("SUMMARY: x", "passed");
  world.startError = new GitHubError("slow down", 403, true);
  const paused = await look();
  assert.deepEqual([paused.state, paused.problem?.code, paused.role], ["paused", "rate_limited", "reviewer"]);
  assert.deepEqual(news.map((n) => n.kind), ["team_stuck"]);
  await look();
  assert.equal(world.started.length, 1, "it doesn't try by itself");
  assert.equal((await tryAgain(deps, "u", of)).problem?.code, "rate_limited");
  world.startError = null;
  const back = await tryAgain(deps, "u", of);
  assert.deepEqual([back.state, back.role, world.started.length, back.rounds], ["working", "reviewer", 2, 0]);
  assert.equal((await tryAgain(deps, "u", of)).state, "working", "twice changes nothing");
  finish(READY);
  assert.equal((await look()).state, "done");
});

test("a helper that fails pauses the team, and a fix that failed leaves the change as it was", async () => {
  const { deps, world, finish, breakDown, look, of } = await coding();
  finish("SUMMARY: x", "failed");
  await look();
  breakDown();
  const paused = await look();
  assert.deepEqual([paused.state, paused.problem?.code, paused.change?.state, paused.change?.runId], ["paused", "failed", "staged", world.started[0].request_id]);
  assert.match(paused.problem!.message, /I can't do that/);
  const back = await tryAgain(deps, "u", of);
  assert.deepEqual([back.state, back.because, back.rounds, world.started.length], ["working", "check", 1, 3], "the same round again, not another one");
  assert.equal(world.started[2].start, `prpocket/fix-${world.started[0].request_id}`);
});

test("what is missing is said before anyone works for nothing", async () => {
  const old = setup();
  old.world.workflow = WORKFLOW.replace(WORKFLOW_VERSION, "prpocket-workflow: 9");
  const first = await startTeam(old.deps, "u", body);
  assert.deepEqual([first.state, first.problem?.code], ["paused", "setup_incomplete"]);
  assert.match(first.problem!.message, /newer PRPocket workflow.*Update the workflow|newer PRPocket workflow.*A better workflow/);
  const keyless = setup();
  keyless.world.secrets = ["CLAUDE_CODE_OAUTH_TOKEN"];
  assert.match((await startTeam(keyless.deps, "u", body)).problem!.message, /^Codex is in your team\. Save OPENAI_API_KEY/);
  assert.equal(keyless.world.started.length, 0);
});

test("a lost sign-in pauses, and after signing in it follows the same run", async () => {
  const { deps, world, finish, look, of } = await coding();
  world.signedOut = true;
  assert.equal((await look()).problem?.code, "unauthenticated");
  world.signedOut = false;
  finish("SUMMARY: x", "passed");
  const back = await tryAgain(deps, "u", of);
  assert.deepEqual([back.role, world.started.length], ["reviewer", 2]);
});

test("GitHub not answering changes nothing, and the page still shows what is known", async () => {
  const { deps, look, teams } = await coding();
  const { github } = deps.runs;
  deps.runs.github = async () => ({ ...(await github()), getBranchSha: async () => null, findWorkflowRun: async () => { throw new GitHubError("down", 502); } }) as never;
  assert.equal((await look()).state, "working");
  assert.equal(teams[0].problem, null);
});

test("a run that GitHub won't tell about for a day pauses the team, so that the timer stops asking", async () => {
  const { deps, of, look, later } = await coding();
  const { github } = deps.runs;
  deps.runs.github = async () => ({ ...(await github()), findWorkflowRun: async () => { throw new GitHubError("Resource not accessible by integration", 403); } }) as never;
  later(23 * 3_600_000);
  await assert.rejects(() => advance(deps, "u", of));
  assert.equal((await look()).state, "working");
  later(2 * 3_600_000);
  assert.equal((await advance(deps, "u", of)).moved, "team_stuck");
  const { state, problem } = await look();
  assert.deepEqual([state, problem?.code], ["paused", "github_error"]);
  // It can come back.
  deps.runs.github = github;
  assert.equal((await tryAgain(deps, "u", of)).state, "working");
});

test("what the user does to the change meanwhile ends the team, and nothing more is started", async () => {
  const reading = async () => {
    const all = await coding();
    all.finish("SUMMARY: x", "passed");
    await all.look();
    return { ...all, made: all.runs[0] };
  };
  const pushed = await reading();
  await confirmRun(pushed.deps.runs, "u", pushed.made.id, { stagedSha: pushed.made.stagedSha });
  pushed.finish(FIX);
  const after = await pushed.look();
  assert.deepEqual([after.state, after.why, pushed.world.started.length], ["done", "pushed", 2]);
  assert.deepEqual(pushed.news, [], "the user did it, so it is not news");

  const gone = await reading();
  await discardRun(gone.deps.runs, "u", gone.made.id);
  gone.finish(FIX);
  assert.deepEqual([(await gone.look()).why, gone.world.started.length], ["discarded", 2]);

  const further = await reading();
  await startRun(further.deps.runs, "u", PR, { instruction: "Also this", requestKey: id(50), follows: further.made.id });
  further.finish(READY);
  // The user's own run is the newest one now, so the review ends by hand.
  const review = further.runs[1];
  Object.assign(review, { state: "answered", note: FIX });
  assert.deepEqual([(await further.look()).why, further.world.started.length], ["taken", 3]);
});

test("stopping ends what goes on and keeps a finished change", async () => {
  const early = await coding();
  assert.deepEqual([(await stopTeam(early.deps, "u", early.of)).why, early.runs[0].state], ["user", "discarded"]);
  assert.equal((await stopTeam(early.deps, "u", early.of)).state, "stopped");
  early.finish("SUMMARY: x", "passed");
  await early.look();
  assert.equal(early.world.started.length, 1);

  const late = await coding();
  late.finish("SUMMARY: x", "passed");
  await late.look();
  const stopped = await stopTeam(late.deps, "u", late.of);
  assert.deepEqual([stopped.change?.state, late.runs[1].state], ["staged", "discarded"]);

  const between = await coding();
  between.finish("SUMMARY: x", "passed");
  between.world.onStart = () => stopTeam(between.deps, "u", between.of);
  assert.equal((await between.look()).state, "stopped");
  assert.equal(between.runs[1].state, "discarded", "a run that was starting at that moment is given up too");
});

test("pictures go to the run that works now, and are gone when the team ends", async () => {
  const all = setup();
  const [one, two] = [id(60), id(61)];
  all.pictures[one] = { team: null, run: null };
  all.pictures[two] = { team: null, run: null };
  const { id: of } = await startTeam(all.deps, "u", { ...body, references: [one, two] });
  assert.deepEqual([all.world.started[0].references, all.pictures[one].run], ["2", all.runs[0].id]);
  all.finish("1. Do it");
  await getTeam(all.deps, "u", of);
  assert.equal(Object.keys(all.pictures).length, 2, "kept for the next one");
  await approvePlan(all.deps, "u", of, {});
  assert.deepEqual([all.world.started[1].references, all.pictures[one].run], ["2", all.runs[1].id]);
  // A day later they are deleted, and the team goes on without them.
  delete all.pictures[one];
  delete all.pictures[two];
  all.finish("SUMMARY: x", "passed");
  await getTeam(all.deps, "u", of);
  assert.equal(all.world.started[2].references, undefined);
  assert.match(all.world.started[2].instruction, /pictures the user sent along are deleted/);

  const ended = setup();
  ended.pictures[one] = { team: null, run: null };
  const team = await startTeam(ended.deps, "u", { ...body, references: [one] });
  await stopTeam(ended.deps, "u", team.id);
  assert.deepEqual(ended.pictures, {});
  await assert.rejects(startTeam(ended.deps, "u", { ...body, requestKey: id(51), references: [one] }), /no longer on PRPocket's server/);
  assert.equal(ended.teams.length, 1, "a team without its pictures is not kept");
});

test("a team works on an issue, on the branch made for it", async () => {
  const { deps, world, finish, branches } = setup();
  const { prId: _, ...rest } = body;
  const team = await startTeam(deps, "u", { ...rest, issueId: ISSUE });
  assert.deepEqual([team.about.kind, team.about.number, team.prId], ["issue", 12, ISSUE]);
  finish("1. Do it");
  await getTeam(deps, "u", team.id);
  await approvePlan(deps, "u", team.id, {});
  finish("SUMMARY: x", "passed");
  assert.equal((await getTeam(deps, "u", team.id)).role, "reviewer");
  assert.ok(Object.keys(branches).includes(world.started[1].branch) && world.started[1].branch !== "main");
});

test("a request is checked, and another user's team is not there", async () => {
  const { deps, world, teams } = setup();
  const refused = (change: object, message: RegExp) => assert.rejects(startTeam(deps, "u", { ...body, ...change }), message);
  await refused({ instruction: " " }, /what to do/);
  await refused({ instruction: "x".repeat(8_001) }, /under 8000/);
  await refused({ requestKey: "1" }, /UUID/);
  await refused({ prId: "1" }, /prId or issueId/);
  await refused({ issueId: ISSUE }, /prId or issueId/);
  await refused({ prId: id(70) }, /no longer has/);
  for (const helpers of [undefined, {}, { coder: "hal" }, { coder: "claude", reviewer: "hal" }, { coder: "claude", planner: 1 }]) await refused({ helpers }, /helpers must name/);
  assert.equal(teams.length, 0);
  const { id: of } = await startTeam(deps, "u", body);
  await refused({ requestKey: id(52) }, /already on this/);
  for (const act of [getTeam, approvePlan, stopTeam, tryAgain, deleteTeam]) {
    await assert.rejects(act(deps, "someone", of, {}), { code: "not_found" });
    await assert.rejects(act(deps, "u", "no-id", {}), { code: "not_found" });
  }
  assert.deepEqual(await listTeams(deps, "someone"), { items: [] });
  assert.equal(world.started.length, 1);
});

test("a team doesn't start next to a change that waits or is being made", async () => {
  const { deps } = setup();
  await startRun(deps.runs, "u", PR, { instruction: "x", requestKey: id(53) });
  await assert.rejects(startTeam(deps, "u", body), { code: "run_active" });
});

test("only text of a sensible length can become the plan", async () => {
  const { deps, finish, world } = setup();
  const { id: of } = await startTeam(deps, "u", body);
  finish("1. Do it");
  await getTeam(deps, "u", of);
  for (const plan of [1, "", " \u200b", "x".repeat(6_001)]) await assert.rejects(approvePlan(deps, "u", of, { plan }), { code: "invalid_request" });
  assert.equal(world.started.length, 1);
});

test("a team is forgotten only when nothing can happen to it any more", async () => {
  const { deps, finish, look, of, runs, teams } = await coding();
  await assert.rejects(deleteTeam(deps, "u", of), /Stop it first/);
  finish("SUMMARY: x", "passed");
  await look();
  finish(READY);
  await look();
  await assert.rejects(deleteTeam(deps, "u", of), /Push or discard it first/);
  await discardRun(deps.runs, "u", runs[0].id);
  await deleteTeam(deps, "u", of);
  assert.deepEqual([teams.length, runs.length], [0, 0]);
});

test("the run's own page follows a team's run without taking its news", async () => {
  const { deps, finish, runs, look, news } = await coding();
  finish("SUMMARY: x", "passed");
  const run = await getRun(deps.runs, "u", runs[0].id);
  assert.deepEqual([run.state, run.check, run.team !== undefined], ["staged", { state: "passed" }, true]);
  assert.deepEqual(news, []);
  assert.equal((await look()).role, "reviewer", "and the team goes on from there");
});

test("addresses", () => {
  const to = (method: string, path: string) => teamRoute(method, `https://x.test/functions/v1${path}`);
  assert.deepEqual(to("GET", "/teams"), { name: "list" });
  assert.deepEqual(to("POST", "/teams"), { name: "start" });
  assert.deepEqual(to("POST", "/teams/a/stop"), { name: "stop", id: "a" });
  for (const [method, path] of [["PUT", "/teams"], ["GET", "/teams/a/stop"], ["POST", "/teams/a/push"], ["POST", "/teams/a/stop/b"]]) assert.throws(() => to(method, path), { code: "not_found" });
});
