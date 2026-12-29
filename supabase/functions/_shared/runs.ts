// Starting an AI agent on a PR, following it, and moving the PR branch once the user
// confirms. Storage and GitHub are injected, so it is testable offline.
import { type AgentId, AGENTS, explainFailure, isAgent, TAKES_AGENT } from "../../../packages/agents/src/agents.ts";
import type { CheckResult } from "../../../packages/agents/src/check.ts";
import { type AgentTask, WorkflowAdapter, type GitHubClient, type HeadRef, type RunHandle, type RunMode, type RunModel, stagingBranchFor } from "../../../packages/agents/src/index.ts";
import { readReport, type RunReport } from "../../../packages/agents/src/report.ts";
import { type JobStep, type Stage, stagesOf } from "../../../packages/agents/src/stages.ts";
import { nameStages } from "../../../packages/agents/src/work.ts";
import { TAKES_CHECK, TAKES_REFERENCES } from "../../../packages/agents/src/workflow.ts";
import { checkForkSetup, type ForkInspector, missingFor, readyFor, type SetupReport } from "../../../packages/agents/src/setup.ts";
import { GitHubError, type Comparison, type GitHubRest } from "../../../packages/github/src/index.ts";
import { type ChangedFile, type CommitNode, decidedFiles, messageFor, noteFor } from "../../../packages/github/src/staged.ts";
import { placeOf, type RunAbout } from "./about.ts";
import { ApiError } from "./errors.ts";
import { readingHome } from "./home.ts";
import type { PrRow } from "./inbox.ts";
import { noteRun, type NewsStore } from "./news.ts";
import { type BranchGitHub, type IssueStore, nameOf, prepareBranch, storedWork } from "./issues.ts";
import { combine, offerForPush, type OneCommitGitHub } from "./one-commit.ts";
import { checkedReferences, type RunReferences } from "./references.ts";

export type RunState = "queued" | "running" | "unknown" | "staged" | "confirmed" | "failed" | "discarded" | "answered" | "replaced" | "aside";
export const ACTIVE: readonly RunState[] = ["queued", "running", "unknown", "staged"];
export const WORKING: readonly RunState[] = ["queued", "running", "unknown"];

export interface RunRow {
  id: string;
  prId: string;
  requestKey: string;
  instruction: string;
  handle: RunHandle | null;
  state: RunState;
  stagedSha: string | null;
  reason: string | null;
  /** What the agent said at the end. */
  note: string | null;
  mode: RunMode;
  /** The earlier run this one builds on or refers to. */
  follows: string | null;
  /** The user's choice. Null leaves it to the agent. */
  model: RunModel | null;
  /** Who does it. Null is Claude. */
  agent: Exclude<AgentId, "claude"> | null;
  logUrl: string | null;
  /** Stored with the run, because the pull request's own row goes when it closes. Null on old runs. */
  about: RunAbout | null;
  /** How many pictures went along. They are gone once it ended. */
  references?: number;
  /** The team this run is a part of. */
  teamId?: string | null;
  /** Finished, but its team still tests, reads or fixes it. Only `activeFor` says so. */
  teamWorks?: boolean;
  /** What the project's own check said about the change. Only for a team's. */
  check?: CheckResult | null;
  createdAt: string;
}

export type NewRun = Pick<RunRow, "id" | "prId" | "requestKey" | "instruction" | "mode" | "follows" | "model" | "agent" | "about" | "references" | "teamId" | "createdAt">;
export type RunPatch = Partial<Pick<RunRow, "handle" | "state" | "stagedSha" | "reason" | "note" | "logUrl" | "check">>;

export interface RunStore {
  /** Refuses a repeated request key, and a second active run of the same mode on one PR. */
  create(userId: string, run: NewRun): Promise<"created" | "duplicate" | "active">;
  byRequestKey(userId: string, requestKey: string): Promise<RunRow | null>;
  get(userId: string, id: string): Promise<RunRow | null>;
  update(userId: string, id: string, patch: RunPatch): Promise<void>;
  /** Changes a state only if it is still `from`. False when it was not, or when another run is active. */
  move(userId: string, id: string, from: RunState, to: RunState): Promise<boolean>;
  /** The active run of this mode, or else the newest. */
  latestFor(userId: string, prId: string, mode: RunMode): Promise<RunRow | null>;
  /** Changes only: a question doesn't stand in the way of anything. */
  activeFor(userId: string, prIds: string[]): Promise<RunRow[]>;
  /** The change that waits next to another try. There is at most one, and only next to an active change. */
  asideFor(userId: string, prId: string): Promise<RunRow | null>;
}

export interface RunView {
  id: string;
  prId: string;
  state: RunState;
  instruction: string;
  stagedSha?: string;
  reason?: string;
  mode: RunMode;
  /** Missing when it was left to the agent. */
  model?: RunModel;
  /** Who does it. Missing for Claude. */
  agent?: AgentId;
  /** On a change that waits to be pushed: the last question about it, such as a second opinion. Only from GET /runs/:id. */
  question?: RunView;
  /** The other try at the same task, when the user asked for one. Only from GET /runs/:id. */
  other?: Pick<RunView, "id" | "state" | "model" | "agent" | "createdAt">;
  /** What the agent says it did, on a finished change. */
  report?: RunReport;
  /** The answer to a question, as Markdown. */
  answer?: string;
  /** The earlier change this one builds on. It comes back if this one is given up. */
  replaces?: string;
  /** Set when the agent read someone else's PR: the commit it looked at. Nothing can be changed there. */
  readSha?: string;
  /** Set when an issue or a ticket is being solved: owner/repo#number, or owner/repo KEY-12. `prId` is then the issue's id. */
  issue?: string;
  /** What it is about, also after the pull request was closed. */
  about?: RunAbout;
  /** The branch a push goes to. */
  branch?: string;
  /** How many pictures went along with the task. */
  references?: number;
  /** The earlier run it continues, whether or not it replaces it. */
  follows?: string;
  /** The team it is a part of. */
  team?: string;
  /** What the project's own check said about the change. */
  check?: CheckResult;
  logUrl?: string;
  /** Live progress, only while GitHub is being asked. */
  stages?: Stage[];
  createdAt: string;
}

/** Whether a run started from an earlier change that was not pushed yet, and took its place. */
const buildsOn = (run: RunRow): boolean => run.mode === "change" && run.handle?.startSha !== undefined;

export const viewOf = (run: RunRow): RunView => ({
  id: run.id,
  prId: run.prId,
  state: run.state,
  instruction: run.instruction,
  ...(run.stagedSha && ["staged", "aside", "confirmed"].includes(run.state) ? { stagedSha: run.stagedSha } : {}),
  ...(run.reason ? { reason: run.reason } : {}),
  mode: run.mode,
  ...(run.model ? { model: run.model } : {}),
  ...(run.agent ? { agent: run.agent } : {}),
  ...(run.note && run.mode === "change" ? { report: readReport(run.note) } : {}),
  ...(run.note && run.mode === "ask" ? { answer: run.note } : {}),
  ...(run.follows && buildsOn(run) ? { replaces: run.follows } : {}),
  ...(run.handle?.pull ? { readSha: run.handle.beforeSha } : {}),
  ...placeOf(run),
  ...(run.references ? { references: run.references } : {}),
  ...(run.follows ? { follows: run.follows } : {}),
  ...(run.teamId ? { team: run.teamId } : {}),
  ...(run.check ? { check: run.check } : {}),
  ...(run.logUrl ? { logUrl: run.logUrl } : {}),
  createdAt: new Date(run.createdAt).toISOString(),
});

export type RunGitHub = GitHubClient & ForkInspector & OneCommitGitHub &
  Pick<GitHubRest, "compare" | "getFailures" | "commitsSince" | "treeOf" | "deleteBranch" | "findFork"> & BranchGitHub;

export interface RunDeps {
  store: RunStore;
  /** The user's cached PR, or null when it is not theirs. */
  pr: (userId: string, prId: string) => Promise<{ owner: string; repo: string; number: number } | null>;
  /** The same, but also for PRs that other people opened. Only for reading. */
  anyPr: (userId: string, prId: string) => Promise<Pick<PrRow, "owner" | "repo" | "number" | "role"> | null>;
  github: () => Promise<RunGitHub>;
  /** The user's inbox. */
  news?: NewsStore;
  references: RunReferences;
  now: () => number;
  /** For tests, which don't wait. */
  wait?: (ms: number) => Promise<void>;
  newId: () => string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_INSTRUCTION = 8_000;
/** GitHub lists a started run within seconds. After this it is not coming. */
export const QUEUE_LIMIT_MS = 30 * 60_000;
/** After this, a repository that can't be found is taken to be gone. */
const GONE_AFTER_MS = 86_400_000;
const MAX_PATCH = 20_000;
const MAX_PATCHES = 200_000;

const noRun = () => new ApiError("not_found", "no such run");

export interface RunRequest {
  instruction?: unknown;
  requestKey?: unknown;
  includeFailures?: unknown;
  mode?: unknown;
  follows?: unknown;
  model?: unknown;
  agent?: unknown;
  another?: unknown;
  references?: unknown;
}

/** What a team adds to one of its runs. Never from a request. */
export interface TeamPart {
  id: string;
  /** All the agent is told. The instruction is only what the user sees of it. */
  text: string;
  /** Everyone in the team: each needs its key before the first one starts. */
  agents: AgentId[];
  /** It goes on from the team's own change, so that must still be waiting. */
  continues: boolean;
  /** The team keeps its pictures until it ends, and lends them to one run at a time. */
  pictures: { count: number; lend: (runId: string, place: string) => Promise<boolean> };
}

function checkedRequest(body: RunRequest) {
  const instruction = typeof body.instruction === "string" ? body.instruction.trim() : "";
  const requestKey = typeof body.requestKey === "string" ? body.requestKey : "";
  if (body.agent !== undefined && !isAgent(body.agent)) throw new ApiError("invalid_request", "agent must be claude, codex or gemini");
  const agent: AgentId = body.agent ?? "claude";
  if (!instruction) throw new ApiError("invalid_request", `Tell ${AGENTS[agent].name} what to do.`);
  if (instruction.length > MAX_INSTRUCTION) throw new ApiError("invalid_request", `Keep it under ${MAX_INSTRUCTION} characters.`);
  if (!UUID.test(requestKey)) throw new ApiError("invalid_request", "requestKey must be a UUID");
  if (body.mode !== undefined && body.mode !== "change" && body.mode !== "ask") throw new ApiError("invalid_request", "mode must be change or ask");
  const mode: RunMode = body.mode ?? "change";
  if (body.follows !== undefined && typeof body.follows !== "string") throw new ApiError("invalid_request", "follows must be a run id");
  if (body.model !== undefined && body.model !== "faster" && body.model !== "stronger") throw new ApiError("invalid_request", "model must be faster or stronger");
  const model: RunModel | undefined = body.model;
  const another = body.another === true;
  if (another && (mode === "ask" || body.follows !== undefined)) throw new ApiError("invalid_request", "another try is a change that follows nothing");
  return { instruction, requestKey, mode, follows: body.follows, model, agent, another, references: checkedReferences(body.references) };
}

/** The first workflow versions that take these. GitHub refuses to start a copy with an input it doesn't know. */
const TAKES_QUESTIONS = 6;
const TAKES_MODEL = 7;

/** `update` is where the app offers the newer workflow. */
function checkVersion({ version = 0 }: SetupReport, { mode, model, references }: ReturnType<typeof checkedRequest>, { start }: Continued, update: string) {
  if ((mode === "ask" || start) && version < TAKES_QUESTIONS) {
    throw new ApiError("setup_incomplete", `Questions and follow-ups need the newer PRPocket workflow. ${update}, merge it, then try again.`);
  }
  if (model && version < TAKES_MODEL) {
    throw new ApiError("setup_incomplete", `Choosing a model needs the newer PRPocket workflow. ${update}, merge it, then try again. Or choose Automatic.`);
  }
  if (references.length && version < TAKES_REFERENCES) {
    throw new ApiError("setup_incomplete", `Adding pictures needs the newer PRPocket workflow. ${update}, merge it, then try again. Or leave them out.`);
  }
}

async function checkSetup(github: RunGitHub, home: { owner: string; repo: string }, agent: AgentId, update: string, team?: TeamPart) {
  const setup = await checkForkSetup(github, home.owner, home.repo);
  if (team && setup.checks.some((c) => c.id === "workflow-file" && c.status === "ok") && (setup.version ?? 0) < TAKES_CHECK) {
    throw new ApiError("setup_incomplete", `A team needs the newer PRPocket workflow, which can run your project's check. ${update}, merge it, then try again.`);
  }
  const without = team?.agents.find((id) => id !== agent && !readyFor(setup, id));
  if (without) throw new ApiError("setup_incomplete", `${AGENTS[without].name} is in your team. ${missingFor(setup, without)}`);
  if (agent !== "claude" && (setup.version ?? 0) > 0 && setup.version! < TAKES_AGENT) {
    throw new ApiError("setup_incomplete", `${AGENTS[agent].name} needs the newer PRPocket workflow. ${update}, merge it, then try again.`);
  }
  if (!readyFor(setup, agent)) throw new ApiError("setup_incomplete", missingFor(setup, agent) || `Finish setting up ${AGENTS[agent].name} first.`);
  return setup;
}

export async function startRun(deps: RunDeps, userId: string, prId: string, body: RunRequest, team?: TeamPart): Promise<RunView> {
  const request = checkedRequest(body);
  const { mode } = request;
  const repeat = await deps.store.byRequestKey(userId, request.requestKey);
  if (repeat) return viewOf(repeat);
  const found = UUID.test(prId) && mode === "ask" ? await deps.anyPr(userId, prId) : null;
  const reading = found?.role === "reviewer";
  const row = reading ? found : UUID.test(prId) ? await deps.pr(userId, prId) : null;
  if (!row) throw new ApiError("not_found", "PRPocket no longer has this pull request. It was probably closed.");
  if (reading && request.references.length) throw new ApiError("invalid_request", "Pictures only go along on your own pull requests. Leave them out to ask about this one.");

  const github = await deps.github();
  const pull = await github.getPull(row);
  if (!pull.open) throw new ApiError("not_found", "This pull request is no longer open.");
  if (!pull.head && !reading) throw new ApiError("setup_incomplete", "The repository this PR came from no longer exists.");
  const home = reading ? await readingHome(github, row, await github.getLogin()) : pull.head;
  if (!home) throw new ApiError("setup_incomplete", `${AGENTS[request.agent].name} reads in your own fork. Fork ${row.owner}/${row.repo} on GitHub first.`);
  const update = 'On the pull request, tap "A better workflow is available"';
  const setup = await checkSetup(github, home, request.agent, update, team);
  const from = await continued(deps, github, userId, prId, request, pull.head, team);
  checkVersion(setup, request, from, update);

  // The agent can't open the original project's logs, so the errors go along with the task.
  const failures = body.includeFailures === true ? await failuresOf(github, row, pull.headSha) : "";
  const instruction = request.instruction + failures;
  const about: RunAbout = { kind: "pr", owner: row.owner, repo: row.repo, number: row.number, title: pull.title };
  return begin(deps, userId, prId, about, { ...request, instruction }, from, `${home.owner}/${home.repo}`, team && { ...team, text: team.text + failures }, (adapter, task, references) =>
    reading
      ? adapter.read({ pr: row, home: { owner: home.owner, repo: home.repo }, sha: pull.headSha, instruction: task, model: request.model })
      : adapter.dispatch({ pr: row, head: pull.head!, mode, start: from.start, instruction: task, model: request.model, references, check: checked(mode, team) }),
  );
}

/** A machine has the last word on a team's change. Anyone else's AI has run the check itself, and a second run of it would double the wait. */
const checked = (mode: RunMode, team?: TeamPart): boolean => mode === "change" && team !== undefined;

/** The same for an issue: on a branch made for it in the user's own copy of the project. */
export async function startIssueRun(deps: RunDeps, issues: Pick<IssueStore, "get" | "setBranch">, userId: string, issueId: string, body: RunRequest, team?: TeamPart): Promise<RunView> {
  const request = checkedRequest(body);
  const { mode } = request;
  const repeat = await deps.store.byRequestKey(userId, request.requestKey);
  if (repeat) return viewOf(repeat);
  const issue = await storedWork(issues, userId, issueId);
  const github = await deps.github();
  const home = await readingHome(github, issue, await github.getLogin());
  if (!home) throw new ApiError("setup_incomplete", `${AGENTS[request.agent].name} works in your own fork. Fork ${issue.owner}/${issue.repo} on GitHub first.`);
  const update = 'On its page, tap "Update the workflow"';
  const setup = await checkSetup(github, home, request.agent, update, team);
  const from = await continued(deps, github, userId, issueId, request, issue.branch, team);
  checkVersion(setup, request, from, update);
  const about: RunAbout = {
    kind: "issue", owner: issue.owner, repo: issue.repo, title: issue.title,
    ...(issue.ticket ? { ticket: issue.ticket.slice(issue.ticket.indexOf("/") + 1) } : { number: issue.number ?? undefined }),
  };
  return begin(deps, userId, issueId, about, request, from, `${home.owner}/${home.repo}`, team, async (adapter, task, references) => {
    // Only now is it certain that no other change is waiting on this branch.
    const head = (from.start || from.rival) && issue.branch ? { owner: issue.branch.owner, repo: issue.branch.repo, branch: issue.branch.branch } : await prepareBranch(github, issues, userId, issue, home, mode === "change");
    const handle = await adapter.dispatch({ pr: { owner: issue.owner, repo: issue.repo, number: issue.number ?? 0 }, head, mode, start: from.start, instruction: task, model: request.model, references, check: checked(mode, team) });
    return { ...handle, issue: nameOf(issue) };
  });
}

interface Continued {
  /** The run the user replies to. */
  earlier: RunRow | null;
  /** The change that was not pushed yet, if that is where it leads. */
  base: RunRow | null;
  start?: AgentTask["start"];
  /** The finished change that is set aside for another try. */
  rival?: RunRow;
}

async function continued(deps: RunDeps, github: RunGitHub, userId: string, prId: string, { follows, another }: { follows?: string; another: boolean }, head: HeadRef | null, team?: TeamPart): Promise<Continued> {
  if (another) return { earlier: null, base: null, rival: await rivalOf(deps, github, userId, prId, head) };
  const earlier = follows === undefined ? null : await owned(deps, userId, follows);
  if (earlier && earlier.prId !== prId) throw noRun();
  const base = earlier && (await unpushed(deps, userId, earlier));
  if (team?.continues && (!base || base.teamId !== team.id)) throw new ApiError("run_active", "The team's change is no longer waiting. It was pushed, discarded or taken further.");
  return { earlier, base, start: base && head ? await startFrom(github, base, head) : undefined };
}

/** The change that waits, if a second try next to it can work. */
async function rivalOf(deps: RunDeps, github: RunGitHub, userId: string, prId: string, head: HeadRef | null): Promise<RunRow> {
  const run = await deps.store.latestFor(userId, prId, "change");
  if (run?.state !== "staged" || !run.handle) throw new ApiError("invalid_request", "There is no finished change to compare another try with.");
  if (await deps.store.asideFor(userId, prId)) throw new ApiError("run_active", "You already have two tries. Discard one before you ask for another.");
  const { head: was, beforeSha } = run.handle;
  const same = head !== null && was.owner === head.owner && was.repo === head.repo && was.branch === head.branch;
  if (!same || (await github.getBranchSha(head)) !== beforeSha) {
    throw new ApiError("branch_moved", "The branch changed since the last change here. Discard that change, then ask again.");
  }
  return run;
}

/** Records the run, then starts it. Either both happen, or the user is told why not. */
async function begin(
  deps: RunDeps,
  userId: string,
  prId: string,
  about: RunAbout,
  { instruction, requestKey, mode, model, agent, references }: ReturnType<typeof checkedRequest>,
  { earlier, base, rival }: Continued,
  where: string,
  team: TeamPart | undefined,
  dispatch: (adapter: WorkflowAdapter, task: string, references: number) => Promise<RunHandle>,
): Promise<RunView> {
  const pictures = team?.pictures.count ?? references.length;
  const run: NewRun = {
    id: deps.newId(), prId, requestKey, instruction, mode,
    follows: base?.id ?? earlier?.id ?? null, about,
    model: model ?? null,
    agent: agent === "claude" ? null : agent,
    references: pictures,
    ...(team ? { teamId: team.id } : {}),
    createdAt: new Date(deps.now()).toISOString(),
  };
  // A follow-up takes the place of the change it builds on, which comes back if this doesn't work out.
  // The same goes for a change that waits next to another try.
  const replaced = rival ?? (mode === "change" && base ? base : null);
  const waits = rival ? "aside" : "replaced";
  if (replaced && !(await deps.store.move(userId, replaced.id, "staged", waits))) {
    throw new ApiError("run_active", "That change was already pushed, discarded or followed up. Refresh, then try again.");
  }
  const giveBack = async () => void (replaced && (await deps.store.move(userId, replaced.id, waits, "staged")));
  let outcome;
  try {
    outcome = await deps.store.create(userId, run);
  } catch (error) {
    await giveBack();
    throw error;
  }
  if (outcome !== "created") await giveBack();
  if (outcome === "active") throw new ApiError("run_active", mode === "ask" ? "Your last question here is still being answered." : "There is already a run here.");
  if (outcome === "duplicate") return viewOf((await deps.store.byRequestKey(userId, requestKey))!);

  let handle: RunHandle;
  try {
    if (pictures && !(await (team ? team.pictures.lend(run.id, where) : deps.references.bind(userId, run.id, where, references)))) {
      throw new ApiError("invalid_request", "The pictures are no longer on PRPocket's server. Add them again.");
    }
    const adapter = new WorkflowAdapter(await deps.github(), () => run.id, agent);
    const place = mode === "ask" && base ? whereIs(base, agent) : "";
    handle = await dispatch(adapter, team ? team.text + place : earlier ? instruction + place + contextOf(earlier) : instruction, pictures);
  } catch (error) {
    const message = startFailure(error, where);
    await deps.store.update(userId, run.id, { state: "failed", reason: message.message });
    await giveBack();
    if (references.length) await deps.references.release(userId, run.id).catch((e: unknown) => console.error("could not release pictures:", e));
    throw message;
  }
  await deps.store.update(userId, run.id, { handle });
  return viewOf((await deps.store.get(userId, run.id))!);
}

/** The finished change a follow-up continues, if any. A question about one leads back to it, and so does a follow-up that failed. */
async function unpushed(deps: RunDeps, userId: string, run: RunRow): Promise<RunRow | null> {
  let at: RunRow | null = run;
  for (let i = 0; at?.follows && (at.mode === "ask" || (at.state === "failed" && buildsOn(at))) && i < 10; i++) at = await deps.store.get(userId, at.follows);
  return at?.mode === "change" && at.state === "staged" && at.handle ? at : null;
}

/** Refuses when either branch moved: the result could then undo someone's commits, and could never be pushed. */
async function startFrom(github: RunGitHub, base: RunRow, head: HeadRef): Promise<NonNullable<AgentTask["start"]>> {
  const { head: was, beforeSha, stagingBranch } = base.handle!;
  const same = was.owner === head.owner && was.repo === head.repo && was.branch === head.branch;
  if (!same || (await github.getBranchSha(head)) !== beforeSha) {
    throw new ApiError("branch_moved", "The PR branch changed since the last change here. Discard that change, then ask again.");
  }
  const sha = stagingBranch ? await github.getBranchSha({ ...head, branch: stagingBranch }) : null;
  if (!stagingBranch || !sha || sha !== base.stagedSha) {
    throw new ApiError("staged_changed", "The last change moved or is gone. Open it again before you follow up.");
  }
  return { branch: stagingBranch, sha };
}

/** Compared with the original project, the change would be mixed up with everything else on the branch. */
const whereIs = ({ handle }: RunRow, agent: AgentId): string =>
  `\n\nThe change is on this branch and not pushed yet. ${agent === "claude" ? `"git diff ${handle!.beforeSha} HEAD"` : ".prpocket/last-change.diff"} shows exactly that change.`;

const MAX_CONTEXT = 4_000;

/** What came before, so the user doesn't have to repeat it. */
function contextOf({ instruction, mode, note, reason, agent, references }: RunRow): string {
  const said = note ?? reason;
  return `\n\nThis continues an earlier ${mode === "ask" ? "question" : "request"}. Do what is written above; the rest is background.\n\nEarlier the user wrote:\n${
    instruction.slice(0, MAX_CONTEXT)
  }${references ? "\n\nThe pictures that went along with that are deleted by now." : ""}${said ? `\n\n${AGENTS[agent ?? "claude"].name}'s result then:\n${said.slice(0, MAX_CONTEXT)}` : ""}`;
}

const MAX_FAILURES = 9_000;

async function failuresOf(github: RunGitHub, pr: { owner: string; repo: string }, sha: string): Promise<string> {
  let failures;
  try {
    failures = await github.getFailures(pr.owner, pr.repo, sha);
  } catch (error) {
    // The task is still worth starting without them.
    console.error("could not read failing checks:", error instanceof Error ? error.message : error);
    return "";
  }
  const text = failures.filter((f) => f.error).map((f) => `Output of the failing check "${f.name}":\n${f.error}`).join("\n\n");
  return text && `\n\n${text.slice(0, MAX_FAILURES)}`;
}

function startFailure(error: unknown, repo: string): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof GitHubError) {
    if (error.rateLimited) return new ApiError("rate_limited", "GitHub's rate limit was reached", error.retryAfter);
    if (error.status === 403 || error.status === 404) {
      return new ApiError("setup_incomplete", `Install the PRPocket GitHub App on ${repo}, then try again.`);
    }
    // GitHub can refuse this way while its settings still report Actions as enabled.
    if (error.status === 422 && /disabled/i.test(error.message)) {
      return new ApiError("setup_incomplete", `GitHub has Actions turned off for ${repo}. Open its Actions tab on GitHub, enable workflows, then try again.`);
    }
    console.error("workflow start refused:", error.message);
    return new ApiError("github_error", "GitHub did not start the workflow. Try again in a moment.");
  }
  // The adapter's own refusals, such as running on the default branch.
  return new ApiError("invalid_request", error instanceof Error ? error.message : "could not start");
}

async function owned(deps: RunDeps, userId: string, id: string): Promise<RunRow> {
  const run = UUID.test(id) ? await deps.store.get(userId, id) : null;
  if (!run) throw noRun();
  return run;
}

/** The pictures are only for the time the agent works. A team's stay for the next one, and go when the team ends. */
async function dropReferences(deps: RunDeps, userId: string, run: RunRow): Promise<void> {
  if (run.references && !run.teamId && WORKING.includes(run.state)) await deps.references.drop(userId, run.id);
}

async function save(deps: RunDeps, userId: string, run: RunRow, patch: RunPatch): Promise<RunRow> {
  if (patch.state && !WORKING.includes(patch.state)) await dropReferences(deps, userId, run);
  await deps.store.update(userId, run.id, patch);
  if (patch.state === "failed") {
    // Another phone may have pushed or discarded it meanwhile. Then that stands.
    const now = await deps.store.get(userId, run.id);
    if (now && now.state !== "failed") return now;
    await bringBack(deps, userId, run);
  }
  const saved = { ...run, ...patch };
  if (run.state !== "staged") await noteRun(deps.news, userId, viewOf(saved), deps.now());
  return saved;
}

/** The change this one was building on is the current one again, or else the other try. */
async function bringBack(deps: RunDeps, userId: string, run: RunRow): Promise<void> {
  if (run.mode !== "change") return;
  // Without a handle the start was cut short. Only a change that was replaced comes back, whatever this one followed.
  if (run.follows && (run.handle === null || buildsOn(run)) && (await deps.store.move(userId, run.follows, "replaced", "staged"))) return;
  const other = await deps.store.asideFor(userId, run.prId);
  if (other) await deps.store.move(userId, other.id, "aside", "staged");
}

/** Asks GitHub where an active run stands. Finished runs are not asked about again. */
export async function getRun(deps: RunDeps, userId: string, id: string): Promise<RunView> {
  const run = await owned(deps, userId, id);
  if (!ACTIVE.includes(run.state)) return withRelated(deps, userId, run);
  const age = deps.now() - Date.parse(run.createdAt);
  const tooOld = age > QUEUE_LIMIT_MS;
  const never = { state: "failed" as const, reason: "GitHub never started the run." };
  if (!run.handle) return viewOf(tooOld ? await save(deps, userId, run, never) : run);

  const github = await deps.github();
  if (run.stagedSha && (await isPushed(github, run.handle, run.stagedSha))) {
    const confirmed = await save(deps, userId, run, { state: "confirmed" });
    await cleanUpAll(deps, userId, run, run.stagedSha);
    await dropOther(deps, userId, run);
    return viewOf(confirmed);
  }
  let status;
  try {
    status = await new WorkflowAdapter(github, () => run.id).status(run.handle, tooOld ? run.createdAt : undefined);
  } catch (error) {
    // Otherwise it would count as working for ever.
    if (!(error instanceof GitHubError) || error.status !== 404 || age < GONE_AFTER_MS) throw error;
    if (run.state === "staged") return withRelated(deps, userId, run);
    return viewOf(await save(deps, userId, run, { state: "failed", reason: "GitHub no longer has this run. The repository it ran in, or its workflow, is gone." }));
  }
  const steps: JobStep[] = "steps" in status && status.steps ? status.steps : [];
  // GitHub looks through the newest runs only. An older one is no longer found, but its change is still there.
  if (status.state === "queued" && run.state === "staged") return withRelated(deps, userId, run);
  // One with an address was found. It waits for its turn, and will start.
  if (status.state === "queued" && !status.url && tooOld) return viewOf(await save(deps, userId, run, never));
  const saved = await save(deps, userId, run, {
      state: status.state,
      logUrl: status.url ?? run.logUrl,
      stagedSha: status.state === "staged" ? status.commitSha : null,
      reason: status.state === "failed" ? explainFailure(run.agent ?? "claude", status.reason) : null,
      note: "note" in status && status.note ? status.note : null,
      ...("check" in status && status.check ? { check: status.check } : {}),
    });
  const work = { instruction: run.instruction, mode: run.mode, onIssue: run.about?.kind === "issue", follows: run.follows !== null, pictures: run.references };
  const stages = nameStages(stagesOf(steps, run.handle.check), work, status.state === "failed");
  return { ...(await withRelated(deps, userId, saved)), ...(status.state === "staged" || status.state === "answered" ? {} : { stages }) };
}

/** With the last question about it and the other try, while it waits for the user. */
async function withRelated(deps: RunDeps, userId: string, run: RunRow): Promise<RunView> {
  const [asked, other] = await Promise.all([run.state === "staged" && run.mode === "change" ? deps.store.latestFor(userId, run.prId, "ask") : null, otherOf(deps, userId, run)]);
  return { ...viewOf(run), ...other, ...(asked?.follows === run.id && asked.state !== "discarded" ? { question: viewOf(asked) } : {}) };
}

/** The other of two tries. */
async function otherOf(deps: RunDeps, userId: string, run: RunRow): Promise<Pick<RunView, "other">> {
  if (run.mode !== "change" || !(run.state === "aside" || ACTIVE.includes(run.state))) return {};
  const found = run.state === "aside" ? await deps.store.latestFor(userId, run.prId, "change") : await deps.store.asideFor(userId, run.prId);
  if (!found || (run.state === "aside" && !ACTIVE.includes(found.state))) return {};
  const { id, state, model, agent, createdAt } = viewOf(found);
  return { other: { id, state, ...(model ? { model } : {}), ...(agent ? { agent } : {}), createdAt } };
}

/** Makes the try that was set aside the current one. The other waits in its place, so the user can change their mind until one is pushed. */
export async function keepRun(deps: RunDeps, userId: string, id: string): Promise<RunView> {
  const run = await owned(deps, userId, id);
  if (run.state !== "staged") {
    if (run.state !== "aside") throw new ApiError("invalid_request", "This change is no longer waiting.");
    const current = await deps.store.latestFor(userId, run.prId, "change");
    const waiting = current && ACTIVE.includes(current.state) ? current : null;
    const changed = () => new ApiError("run_active", "The other try just changed. Refresh, then try again.");
    if (waiting && waiting.state !== "staged") throw new ApiError("run_active", "The other try is still being worked on. Wait for it, or discard it.");
    if (waiting && !(await deps.store.move(userId, waiting.id, "staged", "aside"))) throw changed();
    if (!(await deps.store.move(userId, id, "aside", "staged"))) {
      if (waiting) await deps.store.move(userId, waiting.id, "aside", "staged");
      throw changed();
    }
  }
  return withRelated(deps, userId, await owned(deps, userId, id));
}

/**
 * Whether the PR branch already holds the staged files. The user may have moved it on
 * GitHub, or a push worked but its answer was lost. The commit is the user's own, so only
 * its files can be compared.
 */
async function isPushed(github: RunGitHub, { head, beforeSha }: RunHandle, stagedSha: string): Promise<boolean> {
  const now = await github.getBranchSha(head);
  if (!now || now === beforeSha) return false;
  if (now === stagedSha) return true;
  const [tree, staged] = await Promise.all([now, stagedSha].map((sha) => github.treeOf(head.owner, head.repo, sha)));
  return tree !== null && tree === staged;
}

/** Deletes a finished run's staging branch, and only that. The user's action has already succeeded, so this never fails it. */
async function cleanUp(deps: RunDeps, { id, handle }: RunRow, stagedSha: string): Promise<void> {
  const branch = stagingBranchFor(id);
  if (!handle || handle.stagingBranch !== branch || handle.head.branch === branch) return;
  try {
    await (await deps.github()).deleteBranch({ ...handle.head, branch }, stagedSha);
  } catch (error) {
    console.error("could not delete a staging branch:", error instanceof Error ? error.message : error);
  }
}

/** Also deletes the staging branches of the earlier changes a pushed one was built on. */
async function cleanUpAll(deps: RunDeps, userId: string, run: RunRow, stagedSha: string): Promise<void> {
  await cleanUp(deps, run, stagedSha);
  let at: RunRow | null = run;
  for (let i = 0; at?.follows && buildsOn(at) && i < 20; i++) {
    at = await deps.store.get(userId, at.follows);
    if (at?.state === "replaced" && at.stagedSha) await cleanUp(deps, at, at.stagedSha);
  }
}

/** One of two tries was pushed, so the other can't be any more. */
async function dropOther(deps: RunDeps, userId: string, { prId }: RunRow): Promise<void> {
  const other = await deps.store.asideFor(userId, prId);
  if (other && (await deps.store.move(userId, other.id, "aside", "discarded")) && other.stagedSha) await cleanUpAll(deps, userId, other, other.stagedSha);
}

export async function getDiff(deps: RunDeps, userId: string, id: string) {
  const run = await owned(deps, userId, id);
  if ((run.state !== "staged" && run.state !== "aside") || !run.handle?.stagingBranch) throw new ApiError("invalid_request", "There is no staged change.");
  const github = await deps.github();
  const { head, stagingBranch, beforeSha } = run.handle;
  const stagedSha = await github.getBranchSha({ ...head, branch: stagingBranch });
  if (!stagedSha) throw noRun();
  const [compared, pr, commits] = await Promise.all([
    github.compare(head.owner, head.repo, beforeSha, stagedSha),
    deps.pr(userId, run.prId),
    github.commitsSince(head.owner, head.repo, beforeSha, stagedSha),
  ]);
  const [merge, oneCommit] = await Promise.all([
    mergeReview(deps, github, userId, run, compared, commits ?? [], stagedSha).catch((error: unknown) => {
      if (!(error instanceof GitHubError) || error.rateLimited || error.status === 401) throw error;
      console.error("could not tell a merge apart:", error.message);
      return null;
    }),
    pr ? offerForPush(github, pr, beforeSha, stagedSha) : undefined,
  ]);

  let budget = MAX_PATCHES;
  let truncated = compared.truncated;
  const files = (merge?.files ?? compared.files).map(({ patch, status, sha: _, from, note, ...rest }: ChangedFile & { note?: string }) => {
    const file = { ...rest, ...noteFor({ ...rest, status, from, note }) };
    if (patch === undefined || patch.length > MAX_PATCH || patch.length > budget) {
      truncated = true;
      return file;
    }
    budget -= patch.length;
    return { ...file, patch };
  });
  return {
    stagedSha,
    files,
    ...(merge ? { merge: { from: merge.from, otherFiles: merge.otherFiles } } : {}),
    truncated,
    // What confirmRun gives the commit.
    ...(commits?.length ? { message: messageFor(commits) } : {}),
    compareUrl: `https://github.com/${head.owner}/${head.repo}/compare/${beforeSha}...${stagedSha}`,
    ...(oneCommit ? { oneCommit } : {}),
  };
}

/**
 * When the agent merged the project's latest code, most of the change is other people's
 * work that is already there. This leaves the files where something was decided.
 * Null for any other change, or when it can't be told apart for certain.
 */
async function mergeReview(deps: RunDeps, github: RunGitHub, userId: string, run: RunRow, full: Comparison, commits: CommitNode[], stagedSha: string) {
  const { head, beforeSha } = run.handle!;
  if (full.truncated) return null;
  const merged = [...new Set(commits.flatMap((c) => c.parents.slice(1)))];
  const pr = merged.length === 1 ? await deps.pr(userId, run.prId) : null;
  if (!pr) return null;
  const { baseBranch } = await github.getPull(pr);
  // Only code the project already has may be left out.
  if (!baseBranch || !(await github.contains(pr.owner, pr.repo, baseBranch, merged[0]))) return null;
  const [before, after] = await Promise.all([
    github.compare(head.owner, head.repo, merged[0], beforeSha),
    github.compare(head.owner, head.repo, merged[0], stagedSha),
  ]);
  if (before.truncated || after.truncated) return null;
  const files = decidedFiles(before.files, after.files, full.files);
  const shown = new Set(files.map((f) => f.path));
  return { files, from: baseBranch, otherFiles: full.files.filter((f) => !shown.has(f.path)).length };
}

export async function confirmRun(deps: RunDeps, userId: string, id: string, body: { stagedSha?: unknown; oneCommit?: unknown }): Promise<RunView> {
  const run = await owned(deps, userId, id);
  const reviewed = typeof body.stagedSha === "string" ? body.stagedSha : "";
  if (run.state === "confirmed" && run.stagedSha === reviewed) return viewOf(run);
  if (run.state !== "staged" || !run.handle) throw new ApiError("invalid_request", "There is no staged change to push.");
  if (!reviewed) throw new ApiError("invalid_request", "stagedSha is required");
  const github = await deps.github();
  const pushed = async () => {
    const confirmed = await save(deps, userId, run, { state: "confirmed", stagedSha: reviewed });
    await cleanUpAll(deps, userId, run, reviewed);
    await dropOther(deps, userId, run);
    return viewOf(confirmed);
  };
  try {
    const adapter = new WorkflowAdapter(github, () => run.id);
    if (body.oneCommit === true) {
      await adapter.checkReviewed(run.handle, reviewed);
      await pushAsOne(deps, github, userId, run, reviewed);
    } else {
      await adapter.confirm(run.handle, reviewed);
    }
  } catch (error) {
    // Another phone may have been faster, or only GitHub's answer was lost. The branch itself tells.
    if (await isPushed(github, run.handle, reviewed).catch(() => false)) return pushed();
    if (error instanceof ApiError) throw error;
    if (error instanceof GitHubError) {
      if (error.rateLimited) throw new ApiError("rate_limited", "GitHub's rate limit was reached", error.retryAfter);
      // 422 is "not a fast forward"; a refusal to change workflow files reads differently.
      if (/workflow/i.test(error.message)) {
        throw new ApiError("github_error", "This change edits workflow files, which PRPocket may not push. Push it from GitHub.");
      }
      if (error.status === 422) throw new ApiError("branch_moved", "The PR branch changed. Start another run.");
      if (error.status === 0 || error.status >= 500) {
        throw new ApiError("github_error", "GitHub did not say whether the push worked. Look at the branch on GitHub before you try again.");
      }
      throw new ApiError("github_error", "GitHub refused the push.");
    }
    const message = error instanceof Error ? error.message : "";
    if (message.includes("changed since you reviewed")) throw new ApiError("staged_changed", message);
    if (message.includes("PR branch changed")) throw new ApiError("branch_moved", message);
    throw new ApiError("invalid_request", message || "could not push");
  }
  return pushed();
}

/** The reviewed files as the PR's only commit, in place of the branch's history. */
async function pushAsOne(deps: RunDeps, github: RunGitHub, userId: string, run: RunRow, reviewed: string): Promise<void> {
  const pr = await deps.pr(userId, run.prId);
  if (!pr) throw new ApiError("not_found", "no such pull request");
  const { head, beforeSha } = run.handle!;
  const pull = await github.getPull(pr);
  const now = pull.head;
  if (now && (now.owner !== head.owner || now.repo !== head.repo || now.branch !== head.branch)) {
    throw new ApiError("branch_moved", "This pull request now comes from another branch. Start another run.");
  }
  await combine(github, pr, pull, beforeSha, reviewed);
}

/** GitHub's job would go on and use up the user's limits. The run is given up already, so this never fails that. */
async function stopWork(deps: RunDeps, run: RunRow): Promise<void> {
  if (!run.handle) return;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((done) => setTimeout(done, ms)));
  // GitHub needs a moment before it lists a run that was just started.
  const tries = deps.now() - Date.parse(run.createdAt) < 60_000 ? 4 : 1;
  try {
    const adapter = new WorkflowAdapter(await deps.github(), () => run.id);
    for (let i = 1; !(await adapter.stop(run.handle)) && i < tries; i++) await wait(1_500);
  } catch (error) {
    console.error("could not stop a run on GitHub:", (error as Error).message);
  }
}

/** Gives up on a run. The PR is untouched, and work that still goes on is stopped. */
export async function discardRun(deps: RunDeps, userId: string, id: string): Promise<RunView> {
  let run = await owned(deps, userId, id);
  await dropReferences(deps, userId, run);
  // Only from the state that was read: it may be finishing, or being pushed from another phone.
  for (let tries = 1; ACTIVE.includes(run.state); tries++) {
    const { state } = run;
    if (await deps.store.move(userId, id, state, "discarded")) {
      await bringBack(deps, userId, run);
      // While the agent is still working there is no finished branch to delete.
      if (state === "staged" && run.stagedSha) await cleanUp(deps, run, run.stagedSha);
      if (state !== "staged") await stopWork(deps, run);
      return viewOf({ ...run, state: "discarded" });
    }
    if (tries === 5) throw new ApiError("run_active", "This run is changing right now. Try again in a moment.");
    run = await owned(deps, userId, id);
  }
  // The current change stays as it is.
  if (run.state === "aside" && (await deps.store.move(userId, id, "aside", "discarded"))) {
    if (run.stagedSha) await cleanUpAll(deps, userId, run, run.stagedSha);
    return viewOf({ ...run, state: "discarded" });
  }
  return viewOf(run);
}
