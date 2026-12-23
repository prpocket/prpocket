// A maintainer's morning work on one issue or pull request: who is assigned, who is asked to
// review, closing and reopening, and starting checks that wait for approval. Never merging.
import { buildRank, isWhole } from "../../../packages/github/src/build-files.ts";
import type { GitHubRest } from "../../../packages/github/src/index.ts";
import { GitHubError } from "../../../packages/github/src/index.ts";
import type { ManagedItem, Person, WaitingRun } from "../../../packages/github/src/manage.ts";
import { ApiError } from "./errors.ts";
import type { User } from "./inbox.ts";
import { checked, type ProjectDeps, type ProjectRef, visitPull } from "./projects.ts";
import { MAX_ANSWER, refusal } from "./triage.ts";

export type ManageGitHub = Pick<
  GitHubRest,
  "getManaged" | "findPeople" | "setAssignee" | "setReviewer" | "setState" | "postComment" | "listWaitingRuns" | "approveRun" | "listFiles" | "getPull"
>;
export interface ManageDeps {
  store: Pick<ProjectDeps["store"], "visit">;
  github: () => Promise<ManageGitHub>;
}

export type ManageView = Omit<ManagedItem, "isPrivate" | "canApprove" | "headSha">;

/** What starting a pull request's waiting checks would run. */
export interface WaitingChecks {
  /** The commit all of this is about. Sent back to start them. */
  headSha: string;
  author: string;
  canApprove: boolean;
  runs: WaitingRun[];
  /** The changed files that decide what runs: workflows first, lock files last. */
  files: { path: string; patch?: string; additions: number; deletions: number; note?: string }[];
  /** How many other files it changes. */
  others: number;
  /** True when something is missing above and has to be read on GitHub. */
  truncated: boolean;
  url: string;
}

const LOGIN = /^[a-z\d][a-z\d_-]{0,99}$/i;
const MAX_RUNS = 100;
/** GitHub lists 3,000 files at most, 100 at a time. */
const FILE_PAGES = 30;
const MAX_PATCHES = 400_000;
/** These reverse the direction of text, so code can read differently from what it does. */
const DISGUISE = /[\u202a-\u202e\u2066-\u2069]/;

type Item = ManagedItem & ProjectRef & { number: number };

async function read(github: ManageGitHub, project: ProjectRef, number: number): Promise<Item> {
  const { owner, repo } = checked(project);
  const found = await github.getManaged(owner, repo, number);
  if (!found || found.isPrivate) throw new ApiError("not_found", "no such issue or pull request");
  return { ...found, owner, repo, number };
}

async function readPull(github: ManageGitHub, project: ProjectRef, number: number): Promise<Item & { headSha: string }> {
  const item = await read(github, project, number);
  if (item.kind !== "pull" || !item.headSha) throw new ApiError("invalid_request", "This is an issue, not a pull request.");
  if (item.state !== "open") throw new ApiError("invalid_request", "This pull request is no longer open.");
  return { ...item, headSha: item.headSha };
}

const teamOnly = (what: string) => new ApiError("invalid_request", `Only the project's team can ${what}.`);

export async function getManage(deps: ManageDeps, project: ProjectRef, number: number): Promise<ManageView> {
  const { kind, author, state, canTriage, canClose, canReopen, assignees, requested, suggested } = await read(await deps.github(), project, number);
  return { kind, author, state, canTriage, canClose, canReopen, assignees, requested, suggested };
}

export async function findPeople(deps: ManageDeps, project: ProjectRef, query: string): Promise<{ people: Person[] }> {
  const { owner, repo } = checked(project);
  if (query.length > 100) throw new ApiError("invalid_request", "q is too long");
  const found = await (await deps.github()).findPeople(owner, repo, query.trim());
  if (!found || found.isPrivate) throw new ApiError("not_found", "no such project");
  return { people: found.people };
}

/** Puts one person on or off a list, and answers the whole list. */
export async function setPerson(deps: ManageDeps, project: ProjectRef, number: number, which: "assignees" | "reviewers", input: { login?: unknown; on?: unknown }): Promise<{ people: Person[] }> {
  const { login, on } = input;
  if (typeof login !== "string" || !LOGIN.test(login)) throw new ApiError("invalid_request", "login must be a GitHub name");
  if (typeof on !== "boolean") throw new ApiError("invalid_request", "on must be true or false");
  const github = await deps.github();
  const reviewing = which === "reviewers";
  const item = await (reviewing ? readPull : read)(github, project, number);
  if (!item.canTriage) throw teamOnly(reviewing ? "ask for reviews" : "assign people");
  const same = (other: string) => other.toLowerCase() === login.toLowerCase();
  if (reviewing && on && same(item.author)) throw new ApiError("invalid_request", `${login} opened this pull request, so someone else has to review it.`);

  const before = reviewing ? item.requested : item.assignees;
  if (before.some((p) => same(p.login)) === on) return { people: before };
  let after: string[];
  try {
    after = await (reviewing ? github.setReviewer(item, login, on) : github.setAssignee(item, login, on));
  } catch (error) {
    if (error instanceof GitHubError && error.status === 422) {
      throw new ApiError("invalid_request", `GitHub didn't accept ${login} here. It has to be someone who works on ${item.owner}/${item.repo}.`);
    }
    throw refusal(error, item, reviewing ? "ask for reviews" : "assign people");
  }
  // GitHub leaves out people it doesn't accept without saying so.
  if (after.some(same) !== on) {
    throw new ApiError("invalid_request", on ? `GitHub didn't add ${login}. It has to be someone on the project's team, and there can be 10 at most.` : `GitHub didn't remove ${login}. Try it on GitHub.`);
  }
  return { people: after.map((name) => before.find((p) => p.login === name) ?? { login: name }) };
}

/** `id` is where a reopened pull request can be read. `comment` says what became of the message. */
export interface StateChange {
  state: "open" | "closed";
  id?: string;
  comment?: "posted" | "failed";
}

/** Closes a pull request without merging it, or reopens it or an issue. */
export async function setState(deps: ManageDeps, user: User, project: ProjectRef, number: number, input: { state?: unknown; body?: unknown }): Promise<StateChange> {
  const { state } = input;
  if (state !== "open" && state !== "closed") throw new ApiError("invalid_request", "state must be open or closed");
  if (input.body !== undefined && typeof input.body !== "string") throw new ApiError("invalid_request", "body must be text");
  const body = (input.body ?? "").trim();
  if (body.length > MAX_ANSWER) throw new ApiError("invalid_request", `Keep it under ${MAX_ANSWER} characters.`);
  const github = await deps.github();
  return state === "closed" ? closePull(github, project, number, body) : reopen(deps, github, user, project, number);
}

async function closePull(github: ManageGitHub, project: ProjectRef, number: number, body: string): Promise<StateChange> {
  const item = await readPull(github, project, number);
  if (!item.canClose) throw teamOnly("close this pull request");
  try {
    await github.setState(item, "pull", "closed");
  } catch (error) {
    throw refusal(error, item, "close pull requests");
  }
  if (!body) return { state: "closed" };
  // After closing, so a refusal never leaves a goodbye on a pull request that is still open.
  try {
    await github.postComment(item, body);
    return { state: "closed", comment: "posted" };
  } catch (error) {
    console.error("closed, but could not comment:", (error as Error).message);
    return { state: "closed", comment: "failed" };
  }
}

async function reopen(deps: ManageDeps, github: ManageGitHub, user: User, project: ProjectRef, number: number): Promise<StateChange> {
  const item = await read(github, project, number);
  const what = item.kind === "pull" ? "pull request" : "issue";
  if (item.state === "merged") throw new ApiError("invalid_request", "It was merged, so it can't be reopened.");
  if (item.state === "closed") {
    if (!item.canReopen) throw teamOnly(`reopen this ${what}`);
    try {
      await github.setState(item, item.kind, "open");
    } catch (error) {
      if (error instanceof GitHubError && error.status === 422) {
        throw new ApiError("invalid_request", `GitHub can't reopen this ${what}.${item.kind === "pull" ? " Its branch was probably deleted or rewritten since." : ""}`);
      }
      throw refusal(error, item, `reopen this ${what}`);
    }
  }
  if (item.kind === "issue") return { state: "open" };
  // A closed pull request is forgotten when someone looks at it, so it may need a new id.
  try {
    return { state: "open", id: await visitPull(deps.store, github, user, item) };
  } catch (error) {
    console.error("reopened, but could not store it:", (error as Error).message);
    return { state: "open" };
  }
}

export async function getWaiting(deps: ManageDeps, project: ProjectRef, number: number): Promise<WaitingChecks> {
  const github = await deps.github();
  let item = await readPull(github, project, number);
  // GitHub lists the files of whatever the pull request is at, so a push in between would mix two versions.
  for (let tries = 1; tries <= 2; tries++) {
    const { owner, repo, headSha, author, canApprove } = item;
    const [runs, changed] = await Promise.all([github.listWaitingRuns(owner, repo, headSha), github.listFiles(item, FILE_PAGES)]);
    item = await readPull(github, project, number);
    if (item.headSha !== headSha) continue;

    let room = MAX_PATCHES;
    let { truncated } = changed;
    const files = changed.files
      .map((file) => ({ file, rank: buildRank(file.path) }))
      .filter((f) => f.rank !== null)
      .sort((a, b) => a.rank! - b.rank!)
      .map(({ file }) => {
        const { path, additions, deletions, patch } = file;
        if (!patch || !isWhole(file) || patch.length > room) {
          truncated = true;
          return { path, additions, deletions };
        }
        room -= patch.length;
        return { path, additions, deletions, patch, ...(DISGUISE.test(patch) ? { note: "This has hidden characters that can make code look different from what it does." } : {}) };
      });
    return { headSha, author, canApprove, runs, files, others: changed.files.length - files.length, truncated, url: `https://github.com/${owner}/${repo}/pull/${number}/files` };
  }
  throw new ApiError("branch_moved", "This pull request is changing right now. Try again in a moment.");
}

/** Starts only the runs the user saw, and only for the commit they read. */
export async function approveWaiting(deps: ManageDeps, project: ProjectRef, number: number, input: { headSha?: unknown; runs?: unknown }): Promise<{ started: number }> {
  const { headSha, runs } = input;
  if (typeof headSha !== "string" || !headSha) throw new ApiError("invalid_request", "headSha is required");
  if (!Array.isArray(runs) || runs.length === 0 || runs.length > MAX_RUNS || !runs.every((id) => Number.isSafeInteger(id) && id > 0)) {
    throw new ApiError("invalid_request", `runs is a list of up to ${MAX_RUNS} run ids`);
  }
  const github = await deps.github();
  const item = await readPull(github, project, number);
  if (!item.canApprove) throw new ApiError("invalid_request", "Only people who can write to the project can start these checks.");
  if (item.headSha !== headSha) throw new ApiError("branch_moved", "This pull request changed since you read it. Read the new version before you start its checks.");
  const wanted = (await github.listWaitingRuns(item.owner, item.repo, headSha)).filter((run) => runs.includes(run.id));
  if (wanted.length === 0) throw new ApiError("invalid_request", "These checks no longer wait for approval.");
  let started = 0;
  try {
    for (const run of wanted) {
      await github.approveRun(item.owner, item.repo, run.id);
      started++;
    }
  } catch (error) {
    const reason = refusal(error, item, "start checks");
    if (started > 0 && reason instanceof ApiError) throw new ApiError(reason.code, `${started} of ${wanted.length} started. ${reason.message}`);
    throw reason;
  }
  return { started };
}

export type ManageRoute = ProjectRef & ({ name: "people"; query: string } | { name: "manage" | "assignees" | "reviewers" | "state" | "waiting" | "approve"; number: number });

const ROUTES: Record<string, Exclude<ManageRoute["name"], "people">> = {
  "GET manage": "manage",
  "POST assignees": "assignees",
  "POST reviewers": "reviewers",
  "POST state": "state",
  "GET waiting": "waiting",
  "POST waiting": "approve",
};

/** `/projects/:owner/:repo/people` and `/projects/:owner/:repo/manage/:number` and the like. Null for the other project routes. */
export function manageRoute(method: string, url: string): ManageRoute | null {
  const { pathname, searchParams } = new URL(url);
  const parts = pathname.split("/").filter(Boolean);
  const [owner, repo, kind, number, extra] = parts.slice(parts.indexOf("projects") + 1);
  if (method === "GET" && kind === "people" && !number) return { name: "people", owner, repo, query: searchParams.get("q") ?? "" };
  const name = Object.hasOwn(ROUTES, `${method} ${kind}`) ? ROUTES[`${method} ${kind}`] : null;
  return name && /^\d{1,9}$/.test(number ?? "") && !extra ? { name, owner, repo, number: Number(number) } : null;
}

export async function manage(deps: ManageDeps, user: User, to: ManageRoute, body: () => Promise<Record<string, unknown>>): Promise<unknown> {
  if (to.name === "people") return findPeople(deps, to, to.query);
  if (to.name === "manage") return getManage(deps, to, to.number);
  if (to.name === "waiting") return getWaiting(deps, to, to.number);
  if (to.name === "state") return setState(deps, user, to, to.number, await body());
  if (to.name === "approve") return approveWaiting(deps, to, to.number, await body());
  return setPerson(deps, to, to.number, to.name, await body());
}
