// Solving an issue, or a ticket in a public Jira. PRPocket makes a branch for it in the user's own fork, and from there
// everything works as it does for a pull request: Claude's change is staged, read and
// confirmed. The user opens the pull request on GitHub.
import type { HeadRef } from "../../../packages/agents/src/index.ts";
import type { AgentId } from "../../../packages/agents/src/agents.ts";
import type { ForkInspector, SetupReport } from "../../../packages/agents/src/setup.ts";
import { GitHubError, type GitHubRest } from "../../../packages/github/src/index.ts";
import type { IssueDetail } from "../../../packages/github/src/issues.ts";
import type { SimilarIssue } from "../../../packages/github/src/similar.ts";
import { ApiError } from "./errors.ts";
import type { Home } from "./home.ts";
import { readingSetup, type User } from "./inbox.ts";
import type { SetupStore } from "./setups.ts";
import { type Jira, numberOf, parseRef } from "./jira.ts";
import { type RunStore, type RunView, viewOf } from "./runs.ts";
import { readTicket, type TicketInfo } from "./tickets.ts";

export interface IssueBranch extends HeadRef {
  /** The project's commit it was started from. While it is still there, nothing was pushed. */
  baseSha: string;
}

export interface IssueRow {
  id: string;
  owner: string;
  repo: string;
  /** Null for a ticket. */
  number: number | null;
  /** A ticket in a public Jira, as "host/KEY-12". Not set for an issue on GitHub. */
  ticket?: string | null;
  title: string;
  url: string;
  branch: IssueBranch | null;
}

/** What people call it: "owner/repo#12" or "owner/repo WEB-12". */
export const nameOf = ({ owner, repo, number, ticket }: Pick<IssueRow, "owner" | "repo" | "number" | "ticket">): string =>
  ticket ? `${owner}/${repo} ${parseRef(ticket).key}` : `${owner}/${repo}#${number}`;

export interface IssueStore {
  get(userId: string, id: string): Promise<IssueRow | null>;
  /** Those with a branch, last opened first. */
  started(userId: string): Promise<IssueRow[]>;
  /** Stores an issue the user opens, or finds the stored one. Forgets others that were only looked at long ago. */
  visit(userId: string, issue: Omit<IssueRow, "id" | "branch">): Promise<string>;
  setBranch(userId: string, id: string, branch: IssueBranch): Promise<void>;
  remove(userId: string, id: string): Promise<void>;
}

export type IssueGitHub = ForkInspector & Pick<GitHubRest, "getIssue" | "findFork" | "getBranchSha" | "deleteBranch" | "findGuides" | "getDefaultBranch" | "findMentions">;

export interface IssueDeps {
  store: IssueStore;
  runs: Pick<RunStore, "latestFor">;
  github: () => Promise<IssueGitHub>;
  jira: Jira;
  setups?: SetupStore;
  /** The AI the user chose. */
  agent?: AgentId;
}

export interface IssueView extends Omit<IssueDetail, "isPrivate" | "defaultBranch"> {
  id: string;
  /** Only for a ticket. `number` is then the one in its key. */
  ticket?: TicketInfo;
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

/** An issue on GitHub, for everything that changes it there. */
export async function storedIssue(store: Pick<IssueStore, "get">, userId: string, id: string): Promise<IssueRow & { number: number }> {
  const row = await storedWork(store, userId, id);
  if (row.number === null) throw new ApiError("invalid_request", "This ticket is in Jira. PRPocket only reads there, so do that in Jira.");
  return { ...row, number: row.number };
}

/** An issue or a ticket: what Claude can work on. */
export async function storedWork(store: Pick<IssueStore, "get">, userId: string, id: string): Promise<IssueRow> {
  const row = UUID.test(id) ? await store.get(userId, id) : null;
  if (!row) throw gone();
  return row;
}

/** For the list of what the user started on. */
export function startedView({ branch: _, ticket, number, ...rest }: IssueRow): Omit<IssueRow, "branch"> {
  if (!ticket) return { ...rest, number };
  const { key } = parseRef(ticket);
  return { ...rest, number: numberOf(key), ticket: key };
}

/** Makes an issue available under /issues/:id. */
export async function openIssue(deps: IssueDeps, user: User, ref: { owner: string; repo: string }, number: number): Promise<{ id: string }> {
  const issue = await (await deps.github()).getIssue(ref.owner, ref.repo, number);
  if (!issue || issue.isPrivate) throw gone();
  const { title, url } = issue;
  return { id: await deps.store.visit(user.id, { owner: issue.owner, repo: issue.repo, number, title, url }) };
}

export async function getIssue(deps: IssueDeps, user: User, id: string): Promise<IssueView> {
  const row = await storedWork(deps.store, user.id, id);
  const { ticket } = row;
  const github = await deps.github();
  const [issue, { home, setup }, run, question, tip] = await Promise.all([
    ticket ? readTicket(deps.jira, github, { ...row, ticket }, user.login) : github.getIssue(row.owner, row.repo, row.number!),
    readingSetup(github, row, user, deps.setups, Date.now(), deps.agent),
    deps.runs.latestFor(user.id, id, "change"),
    deps.runs.latestFor(user.id, id, "ask"),
    row.branch && github.getBranchSha(row.branch),
  ]);
  if (!issue || issue.isPrivate) throw gone();
  const { isPrivate: _, defaultBranch, ...rest } = issue;
  const pushed = row.branch && tip && tip !== row.branch.baseSha ? row.branch : null;
  const openUrl = pushed ? await openPullUrl(github, issue, pushed, defaultBranch) : undefined;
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

/** What looks like the same issue in its project. Tickets are in Jira, which isn't searched. */
export async function similarIssues(deps: { store: Pick<IssueStore, "get">; github: () => Promise<Pick<GitHubRest, "findSimilar">> }, user: User, id: string): Promise<{ items: SimilarIssue[] }> {
  const { owner, repo, number, title } = await storedWork(deps.store, user.id, id);
  return { items: number === null ? [] : await (await deps.github()).findSimilar(owner, repo, number, title) };
}

/** PRPocket isn't installed on the project, so only the user can open the pull request there. */
async function openPullUrl(github: IssueGitHub, issue: IssueDetail & { ticket?: TicketInfo }, { owner, branch }: IssueBranch, base: string): Promise<string> {
  // A text of ours would replace the project's template.
  const template = await github.findGuides(issue.owner, issue.repo).then((g) => g.template !== null, () => true);
  const [title, body] = issue.ticket ? [`${issue.ticket.key}: ${issue.title}`, issue.url] : [issue.title, `Fixes #${issue.number}`];
  const query = new URLSearchParams({ expand: "1", title, ...(template ? {} : { body }) });
  return `https://github.com/${issue.owner}/${issue.repo}/compare/${encodeURIComponent(base)}...${owner}:${encodeURIComponent(branch)}?${query}`;
}

/** Stops working on it. A branch that holds pushed work is kept. */
export async function forgetIssue(deps: IssueDeps, user: User, id: string): Promise<void> {
  const row = await storedWork(deps.store, user.id, id);
  // A question reads the branch too, so it can't go before the answer is there.
  const runs = await Promise.all([deps.runs.latestFor(user.id, id, "change"), deps.runs.latestFor(user.id, id, "ask")]);
  if (runs.some((run) => run && ["queued", "running", "unknown", "staged"].includes(run.state))) throw new ApiError("run_active", `There is an open run on this ${row.ticket ? "ticket" : "issue"}. Discard it first.`);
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

/** "issue-12-dark-mode-is-broken", or "WEB-12-dark-mode-is-broken" for a ticket. */
export function branchNameFor(issue: number | string, title: string): string {
  const start = typeof issue === "number" ? `issue-${issue}` : issue;
  const words = title.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z\d]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  return words ? `${start}-${words}` : start;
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
  const name = branchNameFor(issue.ticket ? parseRef(issue.ticket).key : issue.number!, issue.title);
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

export type IssueRoute = { name: "detail" | "forget" | "startRun" | "setup" | "answer" | "close" | "pull" | "similar"; id: string };

/** `/issues/:id`, and `/runs`, `/setup`, `/comments`, `/close`, `/pull` or `/similar` after that. */
export function issueRoute(method: string, url: string): IssueRoute {
  const parts = new URL(url).pathname.split("/").filter(Boolean);
  const [id, action, extra] = parts.slice(parts.indexOf("issues") + 1);
  if (id && !extra) {
    if (method === "GET" && !action) return { name: "detail", id };
    if (method === "GET" && action === "pull") return { name: "pull", id };
    if (method === "GET" && action === "similar") return { name: "similar", id };
    if (method === "DELETE" && !action) return { name: "forget", id };
    if (method === "POST" && action === "runs") return { name: "startRun", id };
    if (method === "POST" && action === "setup") return { name: "setup", id };
    if (method === "POST" && action === "comments") return { name: "answer", id };
    if (method === "POST" && action === "close") return { name: "close", id };
  }
  throw new ApiError("not_found", "no such endpoint");
}
