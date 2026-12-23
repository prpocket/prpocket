// Solving an issue. PRPocket makes a branch for it in the user's own fork, and from there
// everything works as it does for a pull request: Claude's change is staged, read and
// confirmed. The user opens the pull request on GitHub.
import type { HeadRef } from "../../../packages/agents/src/index.ts";
import type { ForkInspector, SetupReport } from "../../../packages/agents/src/setup.ts";
import { checkForkSetup } from "../../../packages/agents/src/setup.ts";
import { GitHubError, type GitHubRest } from "../../../packages/github/src/index.ts";
import type { IssueDetail } from "../../../packages/github/src/issues.ts";
import { ApiError } from "./errors.ts";
import { type Home, readingHome } from "./home.ts";
import type { User } from "./inbox.ts";
import { type RunStore, type RunView, viewOf } from "./runs.ts";

export interface IssueBranch extends HeadRef {
  /** The project's commit it was started from. While it is still there, nothing was pushed. */
  baseSha: string;
}

export interface IssueRow {
  id: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  branch: IssueBranch | null;
}

export interface IssueStore {
  get(userId: string, id: string): Promise<IssueRow | null>;
  /** Those with a branch, last opened first. */
  started(userId: string): Promise<IssueRow[]>;
  /** Stores an issue the user opens, or finds the stored one. Forgets others that were only looked at long ago. */
  visit(userId: string, issue: Omit<IssueRow, "id" | "branch">): Promise<string>;
  setBranch(userId: string, id: string, branch: IssueBranch): Promise<void>;
  remove(userId: string, id: string): Promise<void>;
}

export type IssueGitHub = ForkInspector & Pick<GitHubRest, "getIssue" | "findFork" | "getBranchSha" | "deleteBranch" | "findGuides">;

export interface IssueDeps {
  store: IssueStore;
  runs: Pick<RunStore, "latestFor">;
  github: () => Promise<IssueGitHub>;
}

export interface IssueView extends Omit<IssueDetail, "isPrivate" | "defaultBranch"> {
  id: string;
  setup: SetupReport;
  /** Where Claude works. Missing when the user has no fork of the project yet. */
  home?: Home;
  /** The branch in `home`, once there is one. */
  branch?: string;
  /** GitHub's page for opening the pull request, once something was pushed. */
  openUrl?: string;
  latestRun?: RunView;
  latestQuestion?: RunView;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY = 10_000;
const gone = () => new ApiError("not_found", "no such issue");

export async function storedIssue(store: Pick<IssueStore, "get">, userId: string, id: string): Promise<IssueRow> {
  const row = UUID.test(id) ? await store.get(userId, id) : null;
  if (!row) throw gone();
  return row;
}

/** Makes an issue available under /issues/:id. */
export async function openIssue(deps: IssueDeps, user: User, ref: { owner: string; repo: string }, number: number): Promise<{ id: string }> {
  const issue = await (await deps.github()).getIssue(ref.owner, ref.repo, number);
  if (!issue || issue.isPrivate) throw gone();
  const { title, url } = issue;
  return { id: await deps.store.visit(user.id, { owner: issue.owner, repo: issue.repo, number, title, url }) };
}

export async function getIssue(deps: IssueDeps, user: User, id: string): Promise<IssueView> {
  const row = await storedIssue(deps.store, user.id, id);
  const github = await deps.github();
  const [issue, home, run, question, tip] = await Promise.all([
    github.getIssue(row.owner, row.repo, row.number),
    readingHome(github, row, user.login),
    deps.runs.latestFor(user.id, id, "change"),
    deps.runs.latestFor(user.id, id, "ask"),
    row.branch && github.getBranchSha(row.branch),
  ]);
  if (!issue || issue.isPrivate) throw gone();
  const { isPrivate: _, defaultBranch, ...rest } = issue;
  const pushed = row.branch && tip && tip !== row.branch.baseSha ? row.branch : null;
  const [setup, openUrl] = await Promise.all([
    home ? checkForkSetup(github, home.owner, home.repo) : { ready: false, checks: [] },
    pushed ? openPullUrl(github, issue, pushed, defaultBranch) : undefined,
  ]);
  return {
    ...rest,
    id,
    body: issue.body.slice(0, MAX_BODY),
    comments: issue.comments.map((c) => ({ ...c, body: c.body.slice(0, MAX_BODY) })),
    setup,
    ...(home ? { home } : {}),
    ...(row.branch && tip ? { branch: row.branch.branch } : {}),
    ...(openUrl ? { openUrl } : {}),
    ...(run ? { latestRun: viewOf(run) } : {}),
    ...(question ? { latestQuestion: viewOf(question) } : {}),
  };
}

/** PRPocket isn't installed on the project, so only the user can open the pull request there. */
async function openPullUrl(github: IssueGitHub, issue: IssueDetail, { owner, branch }: IssueBranch, base: string): Promise<string> {
  // A text of ours would replace the project's template.
  const template = await github.findGuides(issue.owner, issue.repo).then((g) => g.template !== null, () => true);
  const query = new URLSearchParams({ expand: "1", title: issue.title, ...(template ? {} : { body: `Fixes #${issue.number}` }) });
  return `https://github.com/${issue.owner}/${issue.repo}/compare/${encodeURIComponent(base)}...${owner}:${encodeURIComponent(branch)}?${query}`;
}

/** Stops working on it. A branch that holds pushed work is kept. */
export async function forgetIssue(deps: IssueDeps, user: User, id: string): Promise<void> {
  const row = await storedIssue(deps.store, user.id, id);
  const run = await deps.runs.latestFor(user.id, id, "change");
  if (run && ["queued", "running", "unknown", "staged"].includes(run.state)) throw new ApiError("run_active", "Claude has an open run on this issue. Discard it first.");
  if (row.branch) {
    try {
      await (await deps.github()).deleteBranch(row.branch, row.branch.baseSha);
    } catch (error) {
      if (!(error instanceof GitHubError) || error.rateLimited || error.status === 401) throw error;
      console.error("could not delete an unused branch:", error.message);
    }
  }
  await deps.store.remove(user.id, id);
}

/** "issue-12-dark-mode-is-broken" */
export function branchNameFor(number: number, title: string): string {
  const words = title.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z\d]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  return words ? `issue-${number}-${words}` : `issue-${number}`;
}

export type BranchGitHub = Pick<GitHubRest, "getDefaultBranch" | "getBranchSha" | "createBranch" | "fastForwardBranch">;

/**
 * The branch an issue is solved on. While nothing was pushed to it, it can be brought up to the
 * project's latest code; `mayMove` is false when a finished change may be waiting on it.
 */
export async function prepareBranch(
  github: BranchGitHub, store: Pick<IssueStore, "setBranch">, userId: string, issue: IssueRow, home: Home, mayMove: boolean,
): Promise<HeadRef> {
  const known = issue.branch;
  const tip = known && (await github.getBranchSha(known));
  if (known && tip && (!mayMove || tip !== known.baseSha)) return { owner: known.owner, repo: known.repo, branch: known.branch };

  const project = { owner: issue.owner, repo: issue.repo };
  const latest = await github.getBranchSha({ ...project, branch: await github.getDefaultBranch(project.owner, project.repo) });
  if (!latest) throw new ApiError("setup_incomplete", `${issue.owner}/${issue.repo} has no code yet.`);
  if (known && tip) {
    if (tip === latest) return { owner: known.owner, repo: known.repo, branch: known.branch };
    try {
      await github.fastForwardBranch(known, latest);
      await store.setBranch(userId, issue.id, { ...known, baseSha: latest });
    } catch (error) {
      // The project rewrote its history, or the fork can't reach the new code. Slightly older code still works.
      if (!(error instanceof GitHubError) || error.status !== 422) throw error;
      console.error("could not bring an issue's branch up to date:", error.message);
    }
    return { owner: known.owner, repo: known.repo, branch: known.branch };
  }

  // A branch that is already there is the user's own work, so it is left alone.
  const name = branchNameFor(issue.number, issue.title);
  let head: HeadRef | null = null;
  for (let n = 1; n <= 5 && !head; n++) {
    const tried = { owner: home.owner, repo: home.repo, branch: n === 1 ? name : `${name}-${n}` };
    if (!(await github.getBranchSha(tried))) head = tried;
  }
  if (!head) throw new ApiError("invalid_request", `Your fork already has several branches called ${name}. Delete the ones you don't need.`);
  try {
    await github.createBranch(head, latest);
  } catch (error) {
    // A question and a change started at the same moment both make it. The slower one uses what is there.
    const same = error instanceof GitHubError && error.status === 422 && (await github.getBranchSha(head)) === latest;
    if (!same && error instanceof GitHubError && error.status === 422) {
      throw new ApiError("setup_incomplete", `${home.owner}/${home.repo} doesn't have the project's latest code. Open it on GitHub, tap "Sync fork", then try again.`);
    }
    if (!same) throw error;
  }
  await store.setBranch(userId, issue.id, { ...head, baseSha: latest });
  return head;
}

export type IssueRoute = { name: "detail" | "forget" | "startRun" | "setup" | "answer" | "close"; id: string };

/** `/issues/:id`, and `/runs`, `/setup`, `/comments` or `/close` after that. */
export function issueRoute(method: string, url: string): IssueRoute {
  const parts = new URL(url).pathname.split("/").filter(Boolean);
  const [id, action, extra] = parts.slice(parts.indexOf("issues") + 1);
  if (id && !extra) {
    if (method === "GET" && !action) return { name: "detail", id };
    if (method === "DELETE" && !action) return { name: "forget", id };
    if (method === "POST" && action === "runs") return { name: "startRun", id };
    if (method === "POST" && action === "setup") return { name: "setup", id };
    if (method === "POST" && action === "comments") return { name: "answer", id };
    if (method === "POST" && action === "close") return { name: "close", id };
  }
  throw new ApiError("not_found", "no such endpoint");
}
