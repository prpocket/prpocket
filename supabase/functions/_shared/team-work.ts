// Moves a team on. team.ts says what comes next, and this does it, for the app, the timer and a second phone alike.
// Every change of a team is conditional on its version, so of several at once only one does each step.
// Storage and GitHub are injected, so it is testable offline.
import { type AgentId, AGENTS, isAgent } from "../../../packages/agents/src/agents.ts";
import type { CheckResult } from "../../../packages/agents/src/check.ts";
import { readReport, type RunReport, sayReport } from "../../../packages/agents/src/report.ts";
import type { Stage } from "../../../packages/agents/src/stages.ts";
import { GitHubError } from "../../../packages/github/src/index.ts";
import type { RunAbout } from "./about.ts";
import { AuthError } from "./auth.ts";
import { ApiError } from "./errors.ts";
import { type HistoryStore, isOpen } from "./history.ts";
import { type IssueRow, type IssueStore, storedWork } from "./issues.ts";
import { type NewsStore, noteTeam, type TeamNews } from "./news.ts";
import { checkedReferences } from "./references.ts";
import { ACTIVE, discardRun, getRun, MAX_INSTRUCTION, type RunDeps, type RunRow, type RunState, type RunView, startIssueRun, startRun, type TeamPart, viewOf } from "./runs.ts";
import {
  type Action, briefFor, broke, clean, endedBy, type Helpers, isOver, isWorking, MAX_PLAN, MAX_ROUNDS, next, patchFor, type Problem, readVerdict, type Role, type Task, type TeamRow, type Verdict, type Why,
} from "./team.ts";

export interface TeamStore {
  /** Refuses a repeated request key, and a second team that isn't over on the same work. */
  create(userId: string, team: TeamRow): Promise<"created" | "duplicate" | "active">;
  byRequestKey(userId: string, key: string): Promise<TeamRow | null>;
  get(userId: string, id: string): Promise<TeamRow | null>;
  /** Changes a team only if it still has this version, and raises that. Null when it was changed meanwhile. */
  update(userId: string, id: string, version: number, patch: Partial<TeamRow>): Promise<TeamRow | null>;
  /** The last changed first. */
  list(userId: string, limit: number): Promise<TeamRow[]>;
  /** Its runs, oldest first. */
  runs(userId: string, id: string): Promise<RunRow[]>;
  /** Forgets the team with its runs, and any mention of those in others. */
  remove(userId: string, id: string): Promise<void>;
  /** Ties unused pictures of this user to the team. False when not all of them are there. */
  takePictures(userId: string, id: string, pictures: string[]): Promise<boolean>;
  /** How many it still has. They are deleted after a day at the latest. */
  countPictures(userId: string, id: string): Promise<number>;
  /** Lets this run fetch them, and no other any more. Answers how many. */
  lendPictures(userId: string, id: string, runId: string, place: string): Promise<number>;
  dropPictures(userId: string, id: string): Promise<void>;
}

export interface TeamDeps {
  store: TeamStore;
  /** For starting work: `pr` refuses other people's pull requests. */
  runs: RunDeps;
  issues: Pick<IssueStore, "get" | "setBranch">;
  pull: (userId: string, id: string) => Promise<{ owner: string; repo: string; number: number; title: string } | null>;
  followers: HistoryStore["followers"];
  news?: NewsStore;
  /** Called when a team starts, so that it moves on without the app. */
  wakeTimer: () => Promise<void>;
  now: () => number;
  newId: () => string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Whoever began to start a run has this long before somebody else tries, with the same request key. */
const LAUNCH_MS = 2 * 60_000;
const TEAMS_SHOWN = 50;
/** After this, a run that GitHub won't tell about stops its team, or the timer would ask for ever. */
const GIVE_UP_MS = 86_400_000;

const noTeam = () => new ApiError("not_found", "no such team");
const time = (deps: TeamDeps): string => new Date(deps.now()).toISOString();
const current = (team: TeamRow): Task => team.tasks[team.tasks.length - 1];

// ---- What the app sees ----

export type TeamState = "working" | "plan" | "paused" | "done" | "stopped";

/** A team in a list. */
export interface TeamLine {
  id: string;
  prId: string;
  about: RunAbout;
  state: TeamState;
  why?: Why;
  problem?: Problem;
  /** Who works now, or did last. */
  role: Role;
  because?: Task["because"];
  helpers: Helpers;
  /** The start of the task. */
  asked: string;
  createdAt: string;
  updatedAt: string;
}

/** One piece of work in a team, with what came of it. */
export interface TeamTask {
  role: Role;
  agent: AgentId;
  because?: Task["because"];
  state: "working" | "done" | "failed" | "stopped";
  runId?: string;
  startedAt: string;
  endedAt?: string;
  /** What the Planner or the Reviewer said, as Markdown. The Coder says it in a report. */
  said?: string;
  report?: RunReport;
  /** The Tester's part. */
  check?: CheckResult;
  verdict?: Pick<Verdict, "ready" | "points">;
  reason?: string;
  /** Live progress, only while GitHub is being asked. */
  stages?: Stage[];
}

export interface TeamView extends TeamLine {
  task: string;
  plan?: string;
  rounds: number;
  maxRounds: number;
  references?: number;
  tasks: TeamTask[];
  /** The newest change, whatever became of it. GET /runs/:id has the rest. */
  change?: { runId: string; state: RunState; branch?: string };
}

const stateOf = (team: TeamRow): TeamState =>
  team.step === "done" || team.step === "stopped" ? team.step : team.problem ? "paused" : team.step === "approving" ? "plan" : "working";

export function lineOfTeam(team: TeamRow): TeamLine {
  const { role, because } = current(team);
  return {
    id: team.id, prId: team.workId, about: team.about, state: stateOf(team),
    ...(team.why ? { why: team.why } : {}), ...(team.problem ? { problem: team.problem } : {}),
    role, ...(because ? { because } : {}), helpers: team.helpers,
    asked: team.task.slice(0, 300).replace(/[\uD800-\uDBFF]$/, ""),
    createdAt: new Date(team.createdAt).toISOString(), updatedAt: new Date(team.updatedAt).toISOString(),
  };
}

function viewOfTask(team: TeamRow, task: Task, run: RunView | undefined): TeamTask {
  const { role, because, at, endedAt } = task;
  const verdict = role === "reviewer" && run?.answer ? readVerdict(run.answer) : null;
  const working = !run || ["queued", "running", "unknown"].includes(run.state);
  const said = role === "coder" ? undefined : (verdict?.said ?? run?.answer);
  return {
    role, agent: team.helpers[role] ?? "claude", ...(because ? { because } : {}),
    state: run?.state === "failed" ? "failed" : run?.state === "discarded" || (working && isOver(team)) ? "stopped" : !working ? "done" : team.problem && !run ? "failed" : "working",
    ...(run ? { runId: run.id } : {}), startedAt: at, ...(endedAt ? { endedAt } : {}),
    ...(said ? { said } : {}), ...(run?.report ? { report: run.report } : {}), ...(run?.check ? { check: run.check } : {}),
    ...(verdict ? { verdict: { ready: verdict.ready, points: verdict.points } } : {}),
    ...(run?.reason ? { reason: run.reason } : {}), ...(run?.stages ? { stages: run.stages } : {}),
  };
}

/** `live` is the current run as GitHub just described it. */
function viewOfTeam(team: TeamRow, rows: RunRow[], live?: RunView): TeamView {
  const runOf = ({ key }: Task) => {
    const row = rows.find((r) => r.requestKey === key);
    return row && (live?.id === row.id ? live : viewOf(row));
  };
  const change = team.tasks.map(runOf).findLast((run) => run?.mode === "change" && run.state !== "failed" && run.stagedSha !== undefined);
  return {
    ...lineOfTeam(team), task: team.task, ...(team.plan ? { plan: team.plan } : {}), rounds: team.rounds, maxRounds: MAX_ROUNDS,
    ...(team.references ? { references: team.references } : {}),
    tasks: team.tasks.map((task) => viewOfTask(team, task, runOf(task))),
    ...(change ? { change: { runId: change.id, state: change.state, ...(change.branch ? { branch: change.branch } : {}) } } : {}),
  };
}

// ---- Moving on ----

async function owned(deps: TeamDeps, userId: string, id: string): Promise<TeamRow> {
  const team = UUID.test(id) ? await deps.store.get(userId, id) : null;
  if (!team) throw noTeam();
  return team;
}

/** Changes a team, tells the inbox when it needs the user, and lets go of the pictures when it is over. Null when somebody else was faster. */
async function change(deps: TeamDeps, userId: string, team: TeamRow, patch: Partial<TeamRow>, byUser = false): Promise<TeamRow | null> {
  const changed = await deps.store.update(userId, team.id, team.version, { ...patch, updatedAt: time(deps) });
  if (!changed) return null;
  if (isOver(changed) && changed.references) await deps.store.dropPictures(userId, team.id);
  const news = byUser ? null : newsOf(changed);
  if (news) {
    const runs = await deps.store.runs(userId, team.id);
    await noteTeam(deps.news, userId, { id: team.id, prId: team.workId, about: team.about, version: changed.version, runId: runs.at(-1)?.id ?? null }, news, deps.now());
  }
  return changed;
}

/** What a team that just changed has to say to its user, if anything. */
export function newsOf(team: Pick<TeamRow, "step" | "problem" | "why">): TeamNews | null {
  if (team.step === "approving") return "team_plan";
  // What the user did to the change themselves is not news to them.
  if (isOver(team)) return team.why === "ready" || team.why === "open" || team.why === "unclear" ? "team_done" : null;
  return team.problem ? "team_stuck" : null;
}

const signIn: Problem = { code: "unauthenticated", message: "PRPocket can't reach GitHub as you any more. Sign in again, then go on." };
const lost: Problem = { code: "github_error", message: "GitHub has not said for a day how this run stands. Look at the repository on GitHub, then try again or stop the team." };
const signedOut = (error: unknown): boolean => (error instanceof AuthError && error.code === "unauthenticated") || (error instanceof GitHubError && error.status === 401);

function problemOf(error: unknown): Problem {
  if (signedOut(error)) return signIn;
  if (error instanceof ApiError) return { code: error.code, message: error.message };
  if (error instanceof GitHubError && error.rateLimited) return { code: "rate_limited", message: "GitHub's rate limit was reached. Wait a little, then try again." };
  console.error("could not start a team's run:", error instanceof Error ? error.message : error);
  return { code: "internal", message: "The next step could not be started. Try again in a moment." };
}

/** The change the team made so far: what the review reads, and what a fix goes on from. */
const changeOf = (team: TeamRow, rows: RunRow[], before?: Task): RunRow | undefined =>
  team.tasks.filter((t) => t.role === "coder" && t !== before).map((t) => rows.find((r) => r.requestKey === t.key)).findLast((r) => r !== undefined && r.state !== "failed");

/** Starts the run of the current task. The caller has claimed it. */
async function launch(deps: TeamDeps, userId: string, team: TeamRow): Promise<TeamRow> {
  const task = current(team);
  const { role, because, key } = task;
  const reread = async () => (await deps.store.get(userId, team.id)) ?? team;
  try {
    const rows = await deps.store.runs(userId, team.id);
    const continues = role === "reviewer" || because !== undefined;
    const base = continues ? changeOf(team, rows, task) : undefined;
    // The user can push, discard or change it further at any time.
    if (continues && base?.state !== "staged") return (await change(deps, userId, team, patchFor(team, endedBy(base?.state), "", time(deps))!, true)) ?? (await reread());
    const review = rows.findLast((r) => r.mode === "ask" && r.follows === base?.id && r.note);
    const pictures = team.references ? await deps.store.countPictures(userId, team.id) : 0;
    const brief = briefFor(team, task, { check: base?.check, report: base?.note && sayReport(base.note), verdict: review?.note ? readVerdict(review.note) : null }, pictures);
    const agent = team.helpers[role] ?? "claude";
    const part: TeamPart = {
      id: team.id, text: brief.text, continues,
      agents: [...new Set([team.helpers.planner, team.helpers.coder, team.helpers.reviewer].filter((a) => a !== null))],
      pictures: { count: pictures, lend: async (runId, place) => (await deps.store.lendPictures(userId, team.id, runId, place)) === pictures },
    };
    const body = {
      instruction: brief.shown.slice(0, MAX_INSTRUCTION), requestKey: key, mode: role === "coder" ? "change" : "ask", agent,
      ...(base ? { follows: base.id } : {}), ...(team.includeFailures && !continues ? { includeFailures: true } : {}),
    };
    const run = await (team.onIssue ? startIssueRun(deps.runs, deps.issues, userId, team.workId, body, part) : startRun(deps.runs, userId, team.workId, body, part));
    const now = await reread();
    // Stopped while this was starting.
    if (isOver(now)) await discardRun(deps.runs, userId, run.id);
    return now;
  } catch (error) {
    const { launchedAt: _, ...unstarted } = task;
    const problem = problemOf(error);
    return (await change(deps, userId, team, { problem, tasks: [...team.tasks.slice(0, -1), unstarted] })) ?? (await reread());
  }
}

/** Takes a team as far as it can go now. `moved`: what it has to tell the user, if this call brought it there. */
export async function advance(deps: TeamDeps, userId: string, id: string): Promise<{ team: TeamRow; live?: RunView; moved?: TeamNews }> {
  let team = await owned(deps, userId, id);
  let live: RunView | undefined;
  let moved: TeamNews | undefined;
  const took = async (changed: TeamRow | null): Promise<boolean> => {
    if (changed) moved = newsOf(changed) ?? undefined;
    team = changed ?? (await owned(deps, userId, id));
    return changed !== null;
  };
  // Each turn is one step. A few are enough: every run that is started ends this.
  for (let turn = 0; turn < 6 && isWorking(team); turn++) {
    const task = current(team);
    const run = await deps.runs.store.byRequestKey(userId, task.key);
    if (!run) {
      // Somebody is starting it right now.
      if (task.launchedAt && deps.now() - Date.parse(task.launchedAt) < LAUNCH_MS) break;
      const claimed = await deps.store.update(userId, id, team.version, { tasks: [...team.tasks.slice(0, -1), { ...task, launchedAt: time(deps) }] });
      if (await took(claimed)) await took(await launch(deps, userId, team));
      continue;
    }
    try {
      live = await getRun(deps.runs, userId, run.id);
    } catch (error) {
      if (!signedOut(error) && deps.now() - Date.parse(task.at) < GIVE_UP_MS) throw error;
      await took(await change(deps, userId, team, { problem: signedOut(error) ? signIn : lost }));
      continue;
    }
    let action: Action = next(team, live);
    if (team.step === "reviewing" && (action.do === "work" || action.do === "end")) {
      // The user can push, discard or change it further while it is read.
      const made = changeOf(team, await deps.store.runs(userId, id));
      if (made?.state !== "staged") action = endedBy(made?.state);
    }
    const patch = patchFor(team, action, deps.newId(), time(deps));
    if (!patch) break;
    live = undefined;
    const user = action.do === "end" && !["ready", "open", "unclear"].includes(action.why);
    if ((await took(await change(deps, userId, team, patch, user))) && action.do === "work") {
      await took(await launch(deps, userId, team));
      break;
    }
  }
  return { team, ...(live ? { live } : {}), ...(moved ? { moved } : {}) };
}

async function show(deps: TeamDeps, userId: string, { team, live }: { team: TeamRow; live?: RunView }): Promise<TeamView> {
  return viewOfTeam(team, await deps.store.runs(userId, team.id), live);
}

// ---- What the user can do ----

export async function getTeam(deps: TeamDeps, userId: string, id: string): Promise<TeamView> {
  try {
    return await show(deps, userId, await advance(deps, userId, id));
  } catch (error) {
    if (!(error instanceof GitHubError)) throw error;
    // What is known is worth more than an error. The next look tries again.
    console.error("could not follow a team:", error.message);
    return show(deps, userId, { team: await owned(deps, userId, id) });
  }
}

/** Never asks GitHub. */
export const listTeams = async (deps: Pick<TeamDeps, "store">, userId: string): Promise<{ items: TeamLine[] }> => ({
  items: (await deps.store.list(userId, TEAMS_SHOWN)).map(lineOfTeam),
});

export interface TeamRequest {
  prId?: unknown;
  issueId?: unknown;
  instruction?: unknown;
  requestKey?: unknown;
  helpers?: unknown;
  references?: unknown;
  includeFailures?: unknown;
}

function checkedHelpers(value: unknown): Helpers {
  const { planner = null, coder, reviewer = null } = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (!isAgent(coder) || !(planner === null || isAgent(planner)) || !(reviewer === null || isAgent(reviewer))) {
    throw new ApiError("invalid_request", "helpers must name an AI as the coder, and an AI or null as the planner and the reviewer");
  }
  return { planner, coder, reviewer };
}

const aboutIssue = ({ owner, repo, number, ticket, title }: IssueRow): RunAbout => ({
  kind: "issue", owner, repo, title, ...(ticket ? { ticket: ticket.slice(ticket.indexOf("/") + 1) } : { number: number ?? undefined }),
});

export async function startTeam(deps: TeamDeps, userId: string, body: TeamRequest): Promise<TeamView> {
  const task = typeof body.instruction === "string" ? body.instruction.trim() : "";
  const requestKey = typeof body.requestKey === "string" && UUID.test(body.requestKey) ? body.requestKey : null;
  if (!task) throw new ApiError("invalid_request", "Tell the team what to do.");
  if (task.length > MAX_INSTRUCTION) throw new ApiError("invalid_request", `Keep it under ${MAX_INSTRUCTION} characters.`);
  if (!requestKey) throw new ApiError("invalid_request", "requestKey must be a UUID");
  const onIssue = body.issueId !== undefined;
  const workId = onIssue ? body.issueId : body.prId;
  if (typeof workId !== "string" || !UUID.test(workId) || (onIssue && body.prId !== undefined)) throw new ApiError("invalid_request", "say what it is about with prId or issueId");
  const helpers = checkedHelpers(body.helpers);
  const references = checkedReferences(body.references);
  const repeat = await deps.store.byRequestKey(userId, requestKey);
  if (repeat) return show(deps, userId, { team: repeat });

  const pull = onIssue ? null : await deps.pull(userId, workId);
  if (!onIssue && !pull) throw new ApiError("not_found", "PRPocket no longer has this pull request. It was probably closed.");
  const about: RunAbout = pull ? { kind: "pr", owner: pull.owner, repo: pull.repo, number: pull.number, title: pull.title } : aboutIssue(await storedWork(deps.issues, userId, workId));
  // Later it would stop the Coder, after the plan was made for nothing.
  const [active] = await deps.runs.store.activeFor(userId, [workId]);
  if (active) throw new ApiError("run_active", active.state === "staged" ? "A finished change is waiting here. Push or discard it before a team starts." : "There is already a run here. Wait for it, or discard it.");

  const at = time(deps);
  const role: Role = helpers.planner ? "planner" : "coder";
  const team: TeamRow = {
    id: deps.newId(), version: 1, requestKey, workId, onIssue, about, task, helpers, includeFailures: body.includeFailures === true, references: references.length,
    step: role === "planner" ? "planning" : "coding", plan: null, rounds: 0, tasks: [{ role, key: deps.newId(), at, launchedAt: at }], problem: null, why: null, createdAt: at, updatedAt: at,
  };
  const outcome = await deps.store.create(userId, team);
  if (outcome === "active") throw new ApiError("run_active", "A team is already on this. Stop it before you start another one.");
  if (outcome === "duplicate") return show(deps, userId, { team: (await deps.store.byRequestKey(userId, requestKey))! });
  if (references.length && !(await deps.store.takePictures(userId, team.id, references))) {
    await deps.store.remove(userId, team.id);
    throw new ApiError("invalid_request", "The pictures are no longer on PRPocket's server. Add them again.");
  }
  await deps.wakeTimer();
  // From here on it is there: when its first run can't start, its page says why and offers to try again.
  return show(deps, userId, { team: await launch(deps, userId, team) });
}

/** The user agrees to the plan, as it is or as they changed it. */
export async function approvePlan(deps: TeamDeps, userId: string, id: string, body: { plan?: unknown }): Promise<TeamView> {
  const team = await owned(deps, userId, id);
  // Another phone, or the same tap twice.
  if (team.step !== "approving") return show(deps, userId, { team });
  if (body.plan !== undefined && typeof body.plan !== "string") throw new ApiError("invalid_request", "plan must be text");
  const plan = body.plan === undefined ? team.plan! : clean(body.plan).trim();
  if (!plan) throw new ApiError("invalid_request", "The plan is empty.");
  if (plan.length > MAX_PLAN) throw new ApiError("invalid_request", `Keep the plan under ${MAX_PLAN} characters.`);
  const approved = await change(deps, userId, team, { ...patchFor(team, { do: "work", role: "coder" }, deps.newId(), time(deps)), plan }, true);
  return show(deps, userId, { team: approved ? await launch(deps, userId, approved) : await owned(deps, userId, id) });
}

/** Ends a team at once. A finished change stays, for the user to read, push or discard. */
export async function stopTeam(deps: TeamDeps, userId: string, id: string): Promise<TeamView> {
  for (let tries = 0; tries < 5; tries++) {
    const team = await owned(deps, userId, id);
    const stopped = isOver(team) ? team : await change(deps, userId, team, patchFor(team, { do: "end", step: "stopped", why: "user" }, "", time(deps))!, true);
    if (!stopped) continue;
    // Also for a second try, in case the first was cut short here.
    const run = await deps.runs.store.byRequestKey(userId, current(stopped).key);
    if (stopped.why === "user" && run && run.state !== "staged" && ACTIVE.includes(run.state)) await discardRun(deps.runs, userId, run.id);
    return show(deps, userId, { team: stopped });
  }
  throw new ApiError("run_active", "This team is changing right now. Try again in a moment.");
}

/** Goes on after a problem: with the same step, in a new run if the last one failed. */
export async function tryAgain(deps: TeamDeps, userId: string, id: string): Promise<TeamView> {
  const team = await owned(deps, userId, id);
  if (!team.problem || isOver(team)) return show(deps, userId, { team });
  const task = current(team);
  const run = await deps.runs.store.byRequestKey(userId, task.key);
  const at = time(deps);
  // Its request key is used up, also when the run was made but could not start.
  const failed = run !== null && (task.endedAt !== undefined || run.state === "failed");
  const { endedAt: _, launchedAt: __, ...same } = task;
  const tasks = failed ? [...team.tasks, { ...same, key: deps.newId(), at, launchedAt: at }] : [...team.tasks.slice(0, -1), run ? task : { ...same, at, launchedAt: at }];
  const again = await change(deps, userId, team, { problem: null, tasks }, true);
  if (!again) return show(deps, userId, { team: await owned(deps, userId, id) });
  return run && !failed ? getTeam(deps, userId, id) : show(deps, userId, { team: await launch(deps, userId, again) });
}

/** Forgets a team that is over, with everything it was told and said. Nothing changes on GitHub. */
export async function deleteTeam(deps: TeamDeps, userId: string, id: string): Promise<void> {
  const team = await owned(deps, userId, id);
  if (!isOver(team)) throw new ApiError("run_active", "This team is not done. Stop it first.");
  for (const run of await deps.store.runs(userId, id)) {
    if (await isOpen({ followers: deps.followers }, userId, run)) throw new ApiError("run_active", "The change of this team is still waiting for you. Push or discard it first.");
  }
  await deps.store.remove(userId, id);
}

export type TeamRoute = { name: "list" } | { name: "start" } | { name: "get" | "delete" | "approve" | "stop" | "again"; id: string };

export function teamRoute(method: string, url: string): TeamRoute {
  const parts = new URL(url).pathname.split("/").filter(Boolean);
  const [id, action, extra] = parts.slice(parts.indexOf("teams") + 1);
  if (!id && method === "GET") return { name: "list" };
  if (!id && method === "POST") return { name: "start" };
  if (id && !action && method === "GET") return { name: "get", id };
  if (id && !action && method === "DELETE") return { name: "delete", id };
  if (id && !extra && method === "POST" && (action === "approve" || action === "stop" || action === "again")) return { name: action, id };
  throw new ApiError("not_found", "no such endpoint");
}
