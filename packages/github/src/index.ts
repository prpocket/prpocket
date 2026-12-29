import type {
  GitHubClient,
  HeadRef,
  PrRef,
  WorkflowRun,
} from "../../agents/src/index.ts";
import type { ForkInspector } from "../../agents/src/setup.ts";
import type { JobStep } from "../../agents/src/stages.ts";
import { ASSIGNED_QUERY, type AssignedIssues, manyMentionsQuery, mentionSearch, type TicketOf, toAssigned, toManyMentions } from "./assigned.ts";
import { filterBy, type IssueFilter, type IssuePage, ISSUES_QUERY, toIssuePage, type Board, BOARD_QUERY, countsQuery, type ProjectCounts, toBoard, toCounts } from "./board.ts";
import { MERGED_QUERY, type MergedPulls, mergedSearch, RELEASE_QUERY, type ReleaseBase, toMergedPulls, toReleaseBase } from "./changes.ts";
import { type Conversation, CONVERSATIONS_QUERY, RESOLVE, THREAD_QUERY, toConversation, toThread, UNRESOLVE } from "./conversations.ts";
import type { LineComment } from "./diff-lines.ts";
import { type Glance, glanceQuery, toGlance } from "./glance.ts";
import { canTriage, type Label, type LabelChoice, LABELS_QUERY, toLabelChoice } from "./labels.ts";
import { type ItemText, MANAGE_QUERY, type ManagedItem, type Milestone, PEOPLE_QUERY, type Person, type Reaction, REACTIONS, TO_DRAFT, TO_READY, toManagedItem, toPeople, toWaitingRuns, type WaitingRun } from "./manage.ts";
import { ISSUE_QUERY, type IssueDetail, toIssueDetail } from "./issues.ts";
import { MENTIONS_QUERY, type Mention, toMentions } from "./mentions.ts";
import { MERGED_LATELY_QUERY, type MergedLately, mergedLatelySearch, toMergedLately } from "./merged.ts";
import { CONTRIBUTIONS_QUERY, type Contributions, PERSON_PARTS, personQuery, type ProfilePerson, PULL_WORK_QUERY, type PullWork, pullWorkSearches, toContributions, toPerson, toPullWork } from "./profile.ts";
import { SIMILAR_QUERY, type SimilarIssue, similarSearch, tellingWords, toSimilar } from "./similar.ts";
import { errorsIn, isPreparing, logBeforeError, outsideCause } from "./failures.ts";
import { type BranchCommit, type ChangedFile, type CommitNode, messageFor } from "./staged.ts";

/** Pages of 100. Large projects have a few hundred checks, and GitHub lists at most 1,000. */
const CHECK_PAGES = 10;

export class GitHubError extends Error {
  readonly status: number;
  /** True for both the hourly limit and GitHub's secondary limits. */
  readonly rateLimited: boolean;
  /** Seconds to wait, when rate limited. */
  readonly retryAfter?: number;
  constructor(message: string, status: number, limit?: { retryAfter: number }) {
    super(message);
    this.name = "GitHubError";
    this.status = status;
    this.rateLimited = limit !== undefined;
    this.retryAfter = limit?.retryAfter;
  }
}

/** An open pull request as search returns it. */
export interface FoundPull {
  owner: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  updatedAt: string;
  author?: string;
  /** Set when the search was for the user's review, asked of them or of one of their teams. */
  reviewRequested?: true;
}

/** `complete` is false when GitHub did not give the whole list. */
export interface FoundPulls {
  pulls: FoundPull[];
  complete: boolean;
}

export interface PullDetail {
  title: string;
  /** Who opened it. Missing for a deleted account. */
  author?: string;
  url: string;
  updatedAt: string;
  open: boolean;
  headSha: string;
  branch: string;
  /** Null when the repository the PR came from has been deleted. */
  head: HeadRef | null;
  /** Null while GitHub is still working it out. */
  mergeable: boolean | null;
  body?: string;
  baseBranch?: string;
  /** Logins and team names still asked to review. */
  requestedReviewers?: string[];
  /** Only the teams among them. */
  requestedTeams?: string[];
  labels?: Label[];
  /** Logins. */
  assignees?: string[];
  draft?: boolean;
}

export interface Comparison {
  files: ChangedFile[];
  /** True when GitHub did not list every file. */
  truncated: boolean;
  /** Commits that `base` lacks, not counting merges. Missing when GitHub did not list them all. */
  commits?: number;
}

/** A pull request that was merged, as an example of what the project accepts. */
export interface MergedPull {
  title: string;
  body: string;
  baseBranch: string;
  isBot: boolean;
}

/** Where a file is, and its page on GitHub. */
export interface FileRef {
  owner: string;
  repo: string;
  path: string;
  url: string;
}

/** An issue comment, an inline review comment, or a review. */
export interface PullComment {
  id: string;
  /** Empty for a deleted account. */
  author: string;
  isBot: boolean;
  body: string;
  path?: string;
  line?: number;
  url: string;
  at: string;
  /** How often each reaction was given. Missing when there are none. */
  reactions?: Partial<Record<Reaction, number>>;
  /** Only for reviews: "APPROVED", "CHANGES_REQUESTED", "COMMENTED", "DISMISSED". */
  reviewState?: string;
  /** Only for reviews: the commit that was reviewed. */
  commitId?: string;
  /** Only for inline comments: the same for every comment of one conversation. */
  conversation?: string;
  /** Only for inline comments, and only when GitHub said so. */
  resolved?: boolean;
  /** The code it was about has changed since. */
  outdated?: boolean;
  /** Only for inline comments: the conversation's own id, and what the user may do in it. */
  thread?: string;
  canReply?: boolean;
  canResolve?: boolean;
}

export interface PullCommit {
  sha: string;
  /** GitHub login, or null when the commit's email belongs to no account. */
  author: string | null;
  at: string;
}

export interface Check {
  name: string;
  state: "passed" | "failed" | "running" | "waiting_approval";
  url: string;
}

/** What is known about a check that failed, from the outside. */
export interface FailedCheck {
  /** What stopped it, when that was not the code: "a download was refused". */
  outside?: string;
  /** GitHub doesn't show its log to the signed-in user. */
  hidden?: boolean;
  /** Where it stopped. Only looked up when the log is hidden. */
  step?: string;
}

/** More failures than this are not looked into. */
const MAX_FAILED = 3;

export interface GitHubRestOptions {
  /** A token for the signed-in user. It is only ever sent to `baseUrl`. */
  token: string;
  fetch?: typeof fetch;
  baseUrl?: string;
  /** How long to wait before trying a failed read again. */
  retryDelayMs?: number;
}

const seg = (s: string): string => encodeURIComponent(s);
/** Branch names contain slashes that must stay as path separators. */
const refPath = (branch: string): string => branch.split("/").map(seg).join("/");
const repoPath = (owner: string, repo: string): string => `/repos/${seg(owner)}/${seg(repo)}`;

// REST can't name the commit it expects to replace, so this one call is GraphQL.
const REPLACE_REF = `mutation($repo: ID!, $name: GitRefname!, $from: GitObjectID!, $to: GitObjectID!) {
  updateRefs(input: { repositoryId: $repo, refUpdates: [{ name: $name, beforeOid: $from, afterOid: $to, force: true }] }) { clientMutationId }
}`;

/** The GitHub calls PRPocket's adapters need, over plain REST. */
export class GitHubRest implements GitHubClient, ForkInspector {
  private readonly token: string;
  private readonly doFetch: typeof fetch;
  private readonly baseUrl: string;
  private readonly retryDelayMs: number;

  constructor(options: GitHubRestOptions) {
    if (!options.token.trim()) throw new Error("a GitHub token is required");
    this.token = options.token;
    this.doFetch = options.fetch ?? fetch;
    this.retryDelayMs = options.retryDelayMs ?? 400;
    this.baseUrl = (options.baseUrl ?? "https://api.github.com").replace(/\/+$/, "");
  }

  async getDefaultBranch(owner: string, repo: string): Promise<string> {
    const data = await this.request("GET", repoPath(owner, repo));
    return str(data, "default_branch");
  }

  /** The user's fork of a repository, or null. A fork that was renamed is not found. */
  async findFork({ owner, repo }: { owner: string; repo: string }, login: string): Promise<{ owner: string; repo: string } | null> {
    const data = await this.orNull(repoPath(login, repo), [403, 404]);
    if (data === null) return null;
    const { parent } = data as { parent?: { full_name?: unknown } | null };
    if (typeof parent?.full_name !== "string") return null;
    const from = parent.full_name.toLowerCase();
    // The project may have a new name since it was stored. GitHub leads the old one there.
    const same = from === `${owner}/${repo}`.toLowerCase() || from === (await this.fullName(owner, repo))?.toLowerCase();
    return same ? { owner: str(obj(data, "owner"), "login"), repo: str(data, "name") } : null;
  }

  private async fullName(owner: string, repo: string): Promise<string | null> {
    const data = await this.orNull(repoPath(owner, repo), [403, 404]);
    return data === null ? null : str(data, "full_name");
  }

  async getBranchSha(head: HeadRef): Promise<string | null> {
    const path = `${repoPath(head.owner, head.repo)}/git/ref/heads/${refPath(head.branch)}`;
    try {
      const data = await this.request("GET", path);
      return str(obj(data, "object"), "sha");
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return null;
      throw error;
    }
  }

  async fastForwardBranch(head: HeadRef, sha: string): Promise<void> {
    const path = `${repoPath(head.owner, head.repo)}/git/refs/heads/${refPath(head.branch)}`;
    // force is always false: GitHub refuses unless `sha` descends from the current tip.
    await this.request("PATCH", path, { sha, force: false });
  }

  /** How many commits of the original project's base branch the PR lacks. Null when GitHub can't say. */
  async behindBy(pr: PrRef, base: string, head: HeadRef): Promise<number | null> {
    // The second page leaves out the files, which can be large.
    const path = `${repoPath(pr.owner, pr.repo)}/compare/${seg(base)}...${seg(`${head.owner}:${head.branch}`)}?per_page=1&page=2`;
    const data = await this.orNull(path, [403, 404, 422]);
    return data === null ? null : num(data, "behind_by");
  }

  /** Whether a branch already has this commit. False when GitHub can't say. */
  async contains(owner: string, repo: string, branch: string, sha: string): Promise<boolean> {
    const data = await this.orNull(`${repoPath(owner, repo)}/compare/${seg(branch)}...${seg(sha)}?per_page=1&page=2`, [403, 404, 422]);
    return data !== null && num(data, "ahead_by") === 0;
  }

  /** The commits added on top of `base`, oldest first, following first parents. Null when `tip` doesn't build on it. */
  async commitsSince(owner: string, repo: string, base: string, tip: string): Promise<CommitNode[] | null> {
    const found: CommitNode[] = [];
    for (let sha: string | undefined = tip; sha && found.length < 50; sha = found[0].parents[0]) {
      if (sha === base) return found;
      const data = await this.request("GET", `${repoPath(owner, repo)}/git/commits/${seg(sha)}`);
      found.unshift({
        sha,
        tree: str(obj(data, "tree"), "sha"),
        parents: list(data, "parents").map((p) => str(p, "sha")),
        message: str(data, "message"),
      });
    }
    return found[0]?.parents[0] === base ? found : null;
  }

  /** The staged work as one commit made by the user, with exactly the same files. Moves no branch. */
  async commitAsUser(head: HeadRef, base: string, staged: string): Promise<string> {
    const commits = await this.commitsSince(head.owner, head.repo, base, staged);
    if (!commits?.length) throw new Error("the staged work doesn't build on the PR branch; run it again");
    // With no author given, GitHub uses the signed-in user.
    const data = await this.request("POST", `${repoPath(head.owner, head.repo)}/git/commits`, {
      message: messageFor(commits),
      tree: commits[commits.length - 1].tree,
      parents: [base, ...new Set(commits.flatMap((c) => c.parents.slice(1)))],
    });
    return str(data, "sha");
  }

  /** Merges a commit into a branch, as the user. Never forces. False when it was already there. */
  async mergeInto(head: HeadRef, sha: string, message: string): Promise<boolean> {
    const data = await this.request("POST", `${repoPath(head.owner, head.repo)}/merges`, { base: head.branch, head: sha, commit_message: message });
    return data !== null;
  }

  async getLogin(): Promise<string> {
    return str(await this.request("GET", "/user"), "login");
  }

  /**
   * Every commit that `tip` has and the project's `base` branch lacks, oldest first, and the
   * newest commit they share. Null when GitHub can't say or doesn't list them all.
   */
  async branchCommits(pr: { owner: string; repo: string }, base: string, tip: string): Promise<{ mergeBase: string; commits: BranchCommit[] } | null> {
    const data = await this.orNull(`${repoPath(pr.owner, pr.repo)}/compare/${seg(base)}...${seg(tip)}?per_page=100`, [404, 422]);
    if (data === null) return null;
    const commits = list(data, "commits").map((item): BranchCommit => {
      const { author } = item as { author?: { login?: unknown } | null };
      const commit = obj(item, "commit") as { message?: unknown; author?: { email?: unknown } | null };
      return {
        sha: str(item, "sha"),
        tree: str(obj(commit, "tree"), "sha"),
        parents: list(item, "parents").map((p) => str(p, "sha")),
        message: typeof commit.message === "string" ? commit.message : "",
        login: typeof author?.login === "string" ? author.login : null,
        email: typeof commit.author?.email === "string" ? commit.author.email : "",
      };
    });
    if (commits.length !== num(data, "total_commits") || commits.length !== num(data, "ahead_by")) return null;
    return { mergeBase: str(obj(data, "merge_base_commit"), "sha"), commits };
  }

  /** What a commit's files amount to: two commits with the same tree hold the same files. */
  async treeOf(owner: string, repo: string, sha: string): Promise<string | null> {
    const data = await this.orNull(`${repoPath(owner, repo)}/git/commits/${seg(sha)}`, [404, 422]);
    return data === null ? null : str(obj(data, "tree"), "sha");
  }

  /** Makes one commit by the signed-in user with exactly the files of `tree`. Moves no branch. */
  async commitTree(head: HeadRef, commit: { tree: string; parents: string[]; message: string }): Promise<string> {
    const { tree, parents, message } = commit;
    const data = await this.request("POST", `${repoPath(head.owner, head.repo)}/git/commits`, { message, tree, parents });
    const made = list(data, "parents").map((p) => str(p, "sha"));
    if (str(obj(data, "tree"), "sha") !== tree || made.join() !== parents.join()) {
      throw new GitHubError("the new commit is not the one that was asked for", 0);
    }
    return str(data, "sha");
  }

  /**
   * Points a branch at a commit that doesn't build on it, replacing its history.
   * GitHub refuses unless the branch is still at `from`, so newer work is never lost;
   * then this throws a GitHubError with status 409. Never the default branch, and never tried twice.
   */
  async replaceBranch(head: HeadRef, from: string, to: string): Promise<void> {
    // Without a real `from`, GitHub would replace whatever is there.
    if (![from, to].every((sha) => /^(?!0+$)[0-9a-f]{40}$/.test(sha))) throw new Error("replacing a branch needs two full commit ids");
    const repo = await this.request("GET", repoPath(head.owner, head.repo));
    if (str(repo, "default_branch") === head.branch) throw new Error("refusing to replace the history of the default branch");
    let failure: GitHubError;
    try {
      const answer = await this.request("POST", "/graphql", {
        query: REPLACE_REF,
        variables: { repo: str(repo, "node_id"), name: `refs/heads/${head.branch}`, from, to },
      });
      // GraphQL reports failures with status 200.
      const { data, errors } = (answer ?? {}) as { data?: { updateRefs?: unknown } | null; errors?: { type?: unknown; message?: unknown }[] };
      if (!errors?.length && data?.updateRefs) return;
      const { type, message } = errors?.[0] ?? {};
      failure = new GitHubError(
        `GitHub updateRefs failed: ${typeof message === "string" ? message : "no details"}`,
        type === "FORBIDDEN" ? 403 : 200,
        type === "RATE_LIMITED" ? { retryAfter: 60 } : undefined,
      );
    } catch (error) {
      if (!(error instanceof GitHubError)) throw error;
      failure = error;
    }
    if (failure.rateLimited || failure.status === 401) throw failure;
    // The answer may be lost after the change was made, and its wording may change. The branch itself tells.
    const now = await this.getBranchSha(head);
    if (now === to) return;
    if (now !== from) throw new GitHubError("the branch moved before it could be replaced", 409);
    throw failure;
  }

  /** Deletes a branch only if it is still at `sha`. */
  async deleteBranch(head: HeadRef, sha: string): Promise<boolean> {
    if ((await this.getBranchSha(head)) !== sha) return false;
    await this.request("DELETE", `${repoPath(head.owner, head.repo)}/git/refs/heads/${refPath(head.branch)}`);
    return true;
  }

  async postComment(pr: PrRef, body: string): Promise<{ id: string; url: string }> {
    const data = await this.request("POST", `${repoPath(pr.owner, pr.repo)}/issues/${pr.number}/comments`, { body });
    return { id: String((data as { id: unknown }).id), url: str(data, "html_url") };
  }

  async startWorkflow(request: {
    owner: string;
    repo: string;
    workflow: string;
    ref: string;
    inputs: Record<string, string>;
  }): Promise<void> {
    const path = `${repoPath(request.owner, request.repo)}/actions/workflows/${seg(request.workflow)}/dispatches`;
    await this.request("POST", path, { ref: request.ref, inputs: request.inputs });
  }

  async findWorkflowRun(query: {
    owner: string;
    repo: string;
    workflow: string;
    title: string;
    /** When it was started. Finds one that many newer runs pushed off GitHub's first page. */
    around?: string;
  }): Promise<WorkflowRun | null> {
    const path =
      `${repoPath(query.owner, query.repo)}/actions/workflows/${seg(query.workflow)}/runs` +
      `?event=workflow_dispatch&per_page=50`;
    const find = async (url: string) => {
      const runs = ((await this.request("GET", url)) as { workflow_runs?: unknown }).workflow_runs;
      if (!Array.isArray(runs)) throw new GitHubError("unexpected response: no workflow_runs list", 0);
      return runs.find((r) => (r as { display_title?: unknown }).display_title === query.title) as
        | { id?: unknown; status?: unknown; conclusion?: unknown; html_url?: unknown }
        | undefined;
    };
    let match = await find(path);
    if (!match && query.around) {
      const at = (ms: number) => new Date(Date.parse(query.around!) + ms).toISOString();
      match = await find(`${path}&created=${encodeURIComponent(`${at(-5 * 60_000)}..${at(30 * 60_000)}`)}`);
    }
    if (!match) return null;
    return {
      id: num(match, "id"),
      status: match.status === "completed" ? "completed" : match.status === "in_progress" ? "in_progress" : "queued",
      conclusion: typeof match.conclusion === "string" ? match.conclusion : null,
      url: typeof match.html_url === "string" ? match.html_url : "",
    };
  }

  /** What a workflow run is called, or null when there is no such run. */
  async getWorkflowRunTitle(owner: string, repo: string, runId: string): Promise<string | null> {
    const run = await this.orNull(`${repoPath(owner, repo)}/actions/runs/${seg(runId)}`, [403, 404]);
    return run ? str(run, "display_title") : null;
  }

  /** Names in the root folder of the default branch. */
  async listRoot(owner: string, repo: string): Promise<string[]> {
    const data = await this.request("GET", `${repoPath(owner, repo)}/contents/`);
    return Array.isArray(data) ? data.map((item) => str(item, "name")) : [];
  }

  async createBranch(head: HeadRef, sha: string): Promise<void> {
    const body = { ref: `refs/heads/${head.branch}`, sha };
    await this.request("POST", `${repoPath(head.owner, head.repo)}/git/refs`, body);
  }

  /** Commits one file to a branch, replacing it if it is there. */
  async putFile(head: HeadRef, path: string, text: string, message: string): Promise<void> {
    const url = `${repoPath(head.owner, head.repo)}/contents/${refPath(path)}`;
    const existing = await this.orNull(`${url}?ref=${seg(head.branch)}`, [404]);
    const content = btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(""));
    await this.request("PUT", url, {
      message,
      content,
      branch: head.branch,
      ...(existing === null ? {} : { sha: str(existing, "sha") }),
    });
  }

  /** The open PR from a branch of the same repository, or null. */
  async findOwnPull(head: HeadRef): Promise<string | null> {
    const q = `state=open&head=${seg(`${head.owner}:${head.branch}`)}`;
    const data = await this.request("GET", `${repoPath(head.owner, head.repo)}/pulls?${q}`);
    return Array.isArray(data) && data.length ? str(data[0], "html_url") : null;
  }

  async openOwnPull(head: HeadRef, base: string, title: string, body: string): Promise<string> {
    const data = await this.request("POST", `${repoPath(head.owner, head.repo)}/pulls`, { title, body, base, head: head.branch });
    return str(data, "html_url");
  }

  async getRunSteps(owner: string, repo: string, runId: number): Promise<JobStep[]> {
    const data = await this.orNull(`${repoPath(owner, repo)}/actions/runs/${runId}/jobs`, [403, 404]);
    const jobs = data === null ? [] : list(data, "jobs");
    // A workflow with several jobs skips those that weren't asked for. A second one continues the first, on a machine of its own.
    const steps = jobs
      .filter((j) => (j as { conclusion?: unknown }).conclusion !== "skipped")
      .flatMap((j, i) => {
        const own = (j as { steps?: unknown }).steps;
        return (Array.isArray(own) ? own : []).filter((s) => i === 0 || !/^(set up|complete) job$/i.test(str(s, "name")));
      });
    const time = (value: unknown) => (typeof value === "string" ? value : null);
    return steps.map((s) => ({
      name: str(s, "name"),
      status: str(s, "status"),
      conclusion: time(s.conclusion),
      startedAt: time(s.started_at),
      completedAt: time(s.completed_at),
    }));
  }

  /** The workflow leaves the agent's closing message as an annotation titled "PRPocket", and other messages under other titles. */
  async getRunNote(owner: string, repo: string, runId: number, wanted = "PRPocket"): Promise<string | null> {
    const base = repoPath(owner, repo);
    const data = await this.orNull(`${base}/actions/runs/${runId}/jobs`, [403, 404]);
    for (const job of data === null ? [] : list(data, "jobs")) {
      // A job's id is also its check run's id.
      const notes = await this.orNull(`${base}/check-runs/${num(job, "id")}/annotations?per_page=100`, [403, 404]);
      for (const note of Array.isArray(notes) ? notes : []) {
        const { title, message } = note as { title?: unknown; message?: unknown };
        if (title === wanted && typeof message === "string" && message.trim()) return message.trim();
      }
    }
    return null;
  }

  /** The error that a failed workflow run left, or null when it left none. */
  async getRunError(owner: string, repo: string, runId: number): Promise<string | null> {
    const base = repoPath(owner, repo);
    const data = await this.orNull(`${base}/actions/runs/${runId}/jobs`, [403, 404]);
    const failed = (data === null ? [] : list(data, "jobs")).find((job) => (job as { conclusion?: unknown }).conclusion === "failure");
    return failed ? this.notedErrors(base, num(failed, "id")) : null;
  }

  /** What the failed checks of a commit reported, by check name. Null when GitHub shares nothing. */
  async getFailures(owner: string, repo: string, sha: string): Promise<{ name: string; error: string | null }[]> {
    const base = repoPath(owner, repo);
    const failed = await this.failedRuns(base, sha);
    return Promise.all(
      failed.slice(0, MAX_FAILED).map(async (run) => {
        const id = num(run, "id");
        const errors = await this.notedErrors(base, id);
        if (errors) return { name: str(run, "name"), error: errors };
        const log = await this.jobLog(base, id);
        return { name: str(run, "name"), error: log && logBeforeError(log) };
      }),
    );
  }

  private async failedRuns(base: string, sha: string): Promise<unknown[]> {
    const [data, workflows] = await Promise.all([
      this.request("GET", `${base}/commits/${seg(sha)}/check-runs?per_page=100`),
      this.orNull(`${base}/actions/runs?head_sha=${seg(sha)}&per_page=100`, [403, 404]),
    ]);
    const old = replacedSuites(workflows);
    return list(data, "check_runs").filter((run) => checkState(run) === "failed" && !old.has(suiteOf(run)));
  }

  private async notedErrors(base: string, id: number): Promise<string | null> {
    const notes = await this.orNull(`${base}/check-runs/${id}/annotations?per_page=100`, [403, 404]);
    return errorsIn(
      (Array.isArray(notes) ? notes : []).map((n) => ({
        level: String(n.annotation_level ?? ""),
        path: String(n.path ?? ""),
        line: typeof n.start_line === "number" ? n.start_line : null,
        message: String(n.message ?? ""),
      })),
    );
  }

  /** Whether a commit's failed checks are about its code. Null when there are too many to look into. */
  async lookIntoFailures(owner: string, repo: string, sha: string): Promise<FailedCheck[] | null> {
    const base = repoPath(owner, repo);
    const failed = await this.failedRuns(base, sha);
    if (failed.length > MAX_FAILED) return null;
    return Promise.all(
      failed.map(async (run): Promise<FailedCheck> => {
        // Others have no log and no steps.
        if ((run as { app?: { slug?: unknown } | null }).app?.slug !== "github-actions") return {};
        const id = num(run, "id");
        const errors = await this.notedErrors(base, id);
        // What it noted down is about the code, or about the machine it ran on.
        if (errors) return known(outsideCause(errors));
        const log = await this.jobLog(base, id);
        if (log) return known(outsideCause(log));
        const job = await this.orNull(`${base}/actions/jobs/${id}`, [403, 404]);
        const { steps } = (job ?? {}) as { steps?: unknown };
        const at = (Array.isArray(steps) ? steps : []).find((x) => (x as { conclusion?: unknown }).conclusion === "failure");
        const step = at ? str(at, "name") : undefined;
        if (step && isPreparing(step)) return { outside: `it stopped at "${step}", before it got to the code` };
        return { hidden: true, ...(step ? { step } : {}) };
      }),
    );
  }

  /** Stops a workflow run. One that is over, or that the user may not stop, is left as it is. */
  async cancelRun(owner: string, repo: string, runId: number): Promise<void> {
    try {
      await this.request("POST", `${repoPath(owner, repo)}/actions/runs/${runId}/cancel`);
    } catch (error) {
      if (!(error instanceof GitHubError) || error.rateLimited || ![403, 404, 409].includes(error.status)) throw error;
    }
  }

  /** Starts the failed parts of a commit's workflows again. False when GitHub doesn't let the user, or there is nothing it could start. */
  async rerunFailed(owner: string, repo: string, sha: string): Promise<boolean> {
    const base = repoPath(owner, repo);
    const data = await this.orNull(`${base}/actions/runs?head_sha=${seg(sha)}&per_page=100`, [403, 404]);
    const old = replacedSuites(data);
    const failed = (data === null ? [] : list(data, "workflow_runs")).filter((run) => {
      const { status, conclusion, check_suite_id: suite } = run as { status?: unknown; conclusion?: unknown; check_suite_id?: unknown };
      return !old.has(suite) && status === "completed" && ["failure", "timed_out", "startup_failure"].includes(String(conclusion));
    });
    let started = false;
    for (const run of failed) {
      try {
        await this.request("POST", `${base}/actions/runs/${num(run, "id")}/rerun-failed-jobs`);
        started = true;
      } catch (error) {
        // The first refusal says that there is no permission. After a start, the others are left as they are.
        if (!(error instanceof GitHubError) || error.rateLimited || ![403, 404, 422].includes(error.status)) throw error;
        break;
      }
    }
    return started;
  }

  /** Only GitHub Actions checks have a log, and GitHub may refuse to share it. */
  private async jobLog(base: string, id: number): Promise<string | null> {
    try {
      return (await this.send("GET", `${base}/actions/jobs/${id}/logs`)).text || null;
    } catch (error) {
      if (error instanceof GitHubError && !error.rateLimited) return null;
      throw error;
    }
  }

  async getFile(owner: string, repo: string, path: string): Promise<string | null> {
    const data = await this.orNull(`${repoPath(owner, repo)}/contents/${refPath(path)}`, [404]);
    if (data === null) return null;
    const { content, encoding } = data as { content?: unknown; encoding?: unknown };
    // Over 1 MB GitHub leaves the text out as well, but then the encoding is "none".
    if (content === "" && encoding !== "none") return "";
    const bytes = Uint8Array.from(atob(str(data, "content").replace(/\s/g, "")), (c) => c.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  }

  async getWorkflowState(owner: string, repo: string, workflow: string): Promise<string | null> {
    const data = await this.orNull(`${repoPath(owner, repo)}/actions/workflows/${seg(workflow)}`, [404]);
    return data === null ? null : str(data, "state");
  }

  async listSecretNames(owner: string, repo: string): Promise<string[] | null> {
    const data = await this.orNull(`${repoPath(owner, repo)}/actions/secrets?per_page=100`, [403, 404]);
    if (data === null) return null;
    const secrets = (data as { secrets?: unknown }).secrets;
    if (!Array.isArray(secrets)) throw new GitHubError("unexpected response: no secrets list", 0);
    return secrets.map((s) => str(s, "name"));
  }

  /**
   * The user's open pull requests in public repositories, newest first.
   * `complete` is false when GitHub did not give the whole list.
   */
  searchOpenPulls(login: string, maxPages = 2): Promise<FoundPulls> {
    return this.searchPulls(`is:pr is:open is:public author:${login}`, maxPages);
  }

  /**
   * Open public pull requests by other people that matter to a reviewer: their review
   * was asked for, they reviewed it, or it is in a repository of theirs.
   */
  async searchReviewPulls(login: string, maxPages = 2): Promise<FoundPulls> {
    const search = (which: string) => this.searchPulls(`is:pr is:open is:public archived:false -author:${login} ${which}:${login}`, maxPages);
    const [requested, reviewed, owned] = await Promise.all([
      search("review-requested"),
      search("reviewed-by"),
      search("user").catch((error: unknown): FoundPulls => {
        // This is how GitHub answers for someone with no public repositories.
        if (error instanceof GitHubError && error.status === 422) return { pulls: [], complete: true };
        throw error;
      }),
    ]);
    const asked = requested.pulls.map((p) => ({ ...p, reviewRequested: true as const }));
    return {
      pulls: unique([...owned.pulls, ...reviewed.pulls, ...asked]),
      complete: requested.complete && reviewed.complete && owned.complete,
    };
  }

  private async searchPulls(query: string, maxPages: number): Promise<FoundPulls> {
    const q = encodeURIComponent(query);
    const pulls: FoundPull[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const { json } = await this.send("GET", `/search/issues?q=${q}&sort=updated&order=desc&per_page=100&page=${page}`);
      const items = list(json, "items");
      for (const item of items) {
        const [owner, repo] = str(item, "repository_url").split("/").slice(-2);
        const { user } = item as { user?: { login?: unknown } | null };
        pulls.push({
          owner,
          repo,
          number: num(item, "number"),
          title: str(item, "title"),
          url: str(item, "html_url"),
          updatedAt: str(item, "updated_at"),
          ...(typeof user?.login === "string" ? { author: user.login } : {}),
        });
      }
      const result = json as { total_count?: unknown; incomplete_results?: unknown };
      if (result.incomplete_results === true) break;
      if (items.length < 100 || pulls.length >= Number(result.total_count)) return { pulls: unique(pulls), complete: true };
    }
    return { pulls: unique(pulls), complete: false };
  }

  async getPull(pr: PrRef): Promise<PullDetail> {
    const data = await this.request("GET", `${repoPath(pr.owner, pr.repo)}/pulls/${pr.number}`);
    const head = obj(data, "head") as { ref?: unknown; repo?: { name?: unknown; owner?: { login?: unknown } } | null };
    const branch = str(head, "ref");
    const { mergeable, draft, body, base, user, requested_reviewers, requested_teams, labels, assignees } = data as {
      mergeable?: unknown;
      draft?: unknown;
      user?: { login?: unknown } | null;
      body?: unknown;
      base?: { ref?: unknown };
      requested_reviewers?: { login?: unknown }[];
      requested_teams?: { name?: unknown }[];
      labels?: { name?: unknown; color?: unknown }[];
      assignees?: { login?: unknown }[];
    };
    const names = (values: unknown[]) => values.filter((name): name is string => typeof name === "string");
    const teams = names((requested_teams ?? []).map((t) => t.name));
    return {
      title: str(data, "title"),
      ...(typeof user?.login === "string" ? { author: user.login } : {}),
      url: str(data, "html_url"),
      updatedAt: str(data, "updated_at"),
      open: str(data, "state") === "open",
      headSha: str(head, "sha"),
      branch,
      head: head.repo ? { owner: str(obj(head.repo, "owner"), "login"), repo: str(head.repo, "name"), branch } : null,
      mergeable: typeof mergeable === "boolean" ? mergeable : null,
      draft: draft === true,
      body: typeof body === "string" ? body : "",
      baseBranch: typeof base?.ref === "string" ? base.ref : "",
      requestedReviewers: [...names((requested_reviewers ?? []).map((r) => r.login)), ...teams],
      requestedTeams: teams,
      labels: (labels ?? []).map((l) => ({ name: String(l.name), color: String(l.color) })),
      assignees: names((assignees ?? []).map((a) => a.login)),
    };
  }

  /** The files changed between two commits of one repository. */
  async compare(owner: string, repo: string, base: string, head: string): Promise<Comparison> {
    const data = await this.request("GET", `${repoPath(owner, repo)}/compare/${seg(base)}...${seg(head)}`);
    const files = list(data, "files").map(changedFile);
    const { commits, total_commits } = data as { commits?: unknown; total_commits?: unknown };
    const all = Array.isArray(commits) && commits.length === total_commits ? commits : null;
    return {
      files,
      // GitHub stops listing at 300 files.
      truncated: files.length >= 300,
      ...(all ? { commits: all.filter((c) => list(c, "parents").length < 2).length } : {}),
    };
  }

  /** Pull requests merged lately, newest activity first. */
  async listMergedPulls(owner: string, repo: string): Promise<MergedPull[]> {
    const data = await this.request("GET", `${repoPath(owner, repo)}/pulls?state=closed&sort=updated&direction=desc&per_page=50`);
    if (!Array.isArray(data)) throw new GitHubError("unexpected response: not a list", 0);
    return data
      .filter((pull) => typeof pull.merged_at === "string")
      .map((pull) => ({
        title: str(pull, "title"),
        body: typeof pull.body === "string" ? pull.body : "",
        baseBranch: str(obj(pull, "base"), "ref"),
        isBot: pull.user?.type === "Bot",
      }));
  }

  /** The project's contributing guide and PR template, wherever it keeps them. */
  async findGuides(owner: string, repo: string): Promise<{ guide: FileRef | null; template: FileRef | null }> {
    const data = await this.orNull(`${repoPath(owner, repo)}/community/profile`, [404]);
    if (data === null) {
      // GitHub has no profile for forks, so look in the usual places.
      const at = (path: string) => ({ owner, repo, path, url: `https://github.com/${seg(owner)}/${seg(repo)}/blob/HEAD/${path}` });
      return { guide: at("CONTRIBUTING.md"), template: at(".github/PULL_REQUEST_TEMPLATE.md") };
    }
    const files = obj(data, "files") as { contributing?: unknown; pull_request_template?: unknown };
    const ref = (file: unknown): FileRef | null => {
      const { url } = (file ?? {}) as { url?: unknown };
      // Can be in the owner's shared .github repository. Only names are taken, so the token stays on baseUrl.
      const at = typeof url === "string" ? /\/repos\/([^/]+)\/([^/]+)\/contents\/([^?]+)/.exec(url) : null;
      return at && { owner: at[1], repo: at[2], path: at[3], url: link(file, "html_url") };
    };
    return { guide: ref(files.contributing), template: ref(files.pull_request_template) };
  }

  /** Names in one folder at a commit or branch. Empty when there is no such folder. */
  async listFolder(owner: string, repo: string, path: string, ref: string): Promise<string[]> {
    const data = await this.orNull(`${repoPath(owner, repo)}/contents/${refPath(path)}?ref=${seg(ref)}`, [404]);
    return Array.isArray(data) ? data.map((item) => str(item, "name")) : [];
  }

  /** The PR's review conversations, oldest first. `complete` is false when there are more than were read. Also says whether the user is on the project's team. */
  async listConversations(pr: PrRef, maxPages = 5): Promise<{ conversations: Conversation[]; complete: boolean; canTriage?: boolean }> {
    const conversations: Conversation[] = [];
    let after: string | null = null;
    let onTeam = false;
    for (let page = 1; page <= maxPages; page++) {
      const data = await this.query(CONVERSATIONS_QUERY, { owner: pr.owner, repo: pr.repo, number: pr.number, after });
      onTeam = canTriage((obj(data, "repository") as { viewerPermission?: unknown }).viewerPermission);
      const threads = obj(obj(obj(data, "repository"), "pullRequest"), "reviewThreads");
      conversations.push(...list(threads, "nodes").map(toConversation).filter((c) => c !== null));
      const next = obj(threads, "pageInfo") as { hasNextPage?: unknown };
      if (next.hasNextPage !== true) return { conversations, complete: true, canTriage: onTeam };
      after = str(next, "endCursor");
    }
    return { conversations, complete: false, canTriage: onTeam };
  }

  /** One review conversation. Null when it isn't on this pull request, or the user can't see it. */
  async getThread(pr: PrRef, thread: string): Promise<Conversation | null> {
    const variables = { owner: pr.owner, repo: pr.repo, number: pr.number, thread };
    const { json, headers } = await this.send("POST", "/graphql", { query: THREAD_QUERY, variables }, true);
    const { data, errors } = (json ?? {}) as { data?: unknown; errors?: GraphQLError[] };
    const found = toThread(data);
    if (found || (data && !errors?.length) || errors?.some((e) => e.type === "NOT_FOUND")) return found;
    throw graphQLFailure(errors, headers);
  }

  /** Answers a review conversation, named by its first comment, as the user. */
  async replyToComment(pr: PrRef, commentId: string, body: string): Promise<string> {
    const data = await this.request("POST", `${repoPath(pr.owner, pr.repo)}/pulls/${pr.number}/comments/${seg(commentId)}/replies`, { body });
    return str(data, "html_url");
  }

  setResolved(thread: string, resolved: boolean): Promise<void> {
    return this.mutate(resolved ? RESOLVE : UNRESOLVE, { thread });
  }

  /** A change through GraphQL. A refusal counts as 403, as it would elsewhere. */
  private async mutate(query: string, variables: Record<string, unknown>): Promise<void> {
    const { json, headers } = await this.send("POST", "/graphql", { query, variables });
    const { data, errors } = (json ?? {}) as { data?: unknown; errors?: GraphQLError[] };
    if (data && !errors?.length) return;
    const failure = graphQLFailure(errors, headers);
    const refused = !failure.rateLimited && errors?.some((e) => e.type === "FORBIDDEN" || e.type === "NOT_FOUND");
    throw refused ? new GitHubError(failure.message, 403) : failure;
  }

  /** What is open in a project. Null when there is no such project, or the user can't see it. */
  async getBoard(owner: string, repo: string, after: string | null = null): Promise<Board | null> {
    // Two requests at once, because one for both takes GitHub about a second longer.
    const [{ json, headers }, first] = await Promise.all([
      this.send("POST", "/graphql", { query: BOARD_QUERY, variables: { owner, repo, after } }, true),
      after === null ? this.listIssues(owner, repo, null, null) : null,
    ]);
    const { data, errors } = (json ?? {}) as { data?: { repository?: Record<string, unknown> | null } | null; errors?: GraphQLError[] };
    if (data?.repository) return toBoard(data.repository, first);
    if (errors?.some((e) => e.type === "NOT_FOUND")) return null;
    throw graphQLFailure(errors, headers);
  }

  /** A project's latest release, and the branch it is made from. Null when there is no such project, or the user can't see it. */
  async getReleaseBase(owner: string, repo: string): Promise<ReleaseBase | null> {
    const found = await this.repository(RELEASE_QUERY, { owner, repo });
    return found && toReleaseBase(found);
  }

  /** Pull requests merged into a branch since then: the 100 that were opened last, and how many there are. */
  async listMerged(owner: string, repo: string, branch: string, since: string): Promise<MergedPulls> {
    return toMergedPulls((await this.query(MERGED_QUERY, { search: mergedSearch(owner, repo, branch, since) })) as Record<string, unknown>);
  }

  /** Open issues, newest first. Null when there is no such project, or the user can't see it. */
  async listIssues(owner: string, repo: string, after: string | null, filter: IssueFilter | null): Promise<IssuePage | null> {
    const variables = { owner, repo, after, filter: filterBy(filter) };
    const { json, headers } = await this.send("POST", "/graphql", { query: ISSUES_QUERY, variables }, true);
    const { data, errors } = (json ?? {}) as { data?: { repository?: Record<string, unknown> | null } | null; errors?: GraphQLError[] };
    if (data?.repository) return toIssuePage(data.repository);
    if (errors?.some((e) => e.type === "NOT_FOUND")) return null;
    throw graphQLFailure(errors, headers);
  }

  /** Null when nothing has this number, or the user can't see it. */
  async getLabels(owner: string, repo: string, number: number): Promise<LabelChoice | null> {
    const pages: LabelChoice[] = [];
    let after: string | null = null;
    do {
      const { json, headers } = await this.send("POST", "/graphql", { query: LABELS_QUERY, variables: { owner, repo, number, after } }, true);
      const { data, errors } = (json ?? {}) as { data?: { repository?: Record<string, unknown> | null } | null; errors?: GraphQLError[] };
      const read = data?.repository ? toLabelChoice(data.repository) : null;
      if (!read) {
        if (errors?.some((e) => e.type === "NOT_FOUND")) return null;
        throw graphQLFailure(errors, headers);
      }
      pages.push(read.choice);
      after = read.next;
    } while (after && pages.length < 5);
    return { ...pages[0], all: pages.flatMap((p) => p.all) };
  }

  /** GitHub makes a new label out of a name it doesn't know, so check the names first. */
  async addLabels(item: PrRef, labels: string[]): Promise<void> {
    await this.request("POST", `${repoPath(item.owner, item.repo)}/issues/${item.number}/labels`, { labels });
  }

  async removeLabel(item: PrRef, label: string): Promise<void> {
    // In an address these mean a folder: "." would remove every label.
    if (label === "." || label === "..") throw new GitHubError(`the label "${label}" can't be named in an address`, 422);
    await this.request("DELETE", `${repoPath(item.owner, item.repo)}/issues/${item.number}/labels/${encodeURIComponent(label)}`);
  }

  async closeIssue(issue: PrRef, reason: "completed" | "not_planned"): Promise<void> {
    await this.request("PATCH", `${repoPath(issue.owner, issue.repo)}/issues/${issue.number}`, { state: "closed", state_reason: reason });
  }

  /** What a maintainer can set. Null when nothing has this number, or the user can't see it. */
  async getManaged(owner: string, repo: string, number: number): Promise<ManagedItem | null> {
    const repository = await this.repository(MANAGE_QUERY, { owner, repo, number });
    return repository && toManagedItem(repository);
  }

  /** People who can be assigned, by login or name. Null when there is no such project. */
  async findPeople(owner: string, repo: string, query: string): Promise<{ isPrivate: boolean; people: Person[] } | null> {
    const repository = await this.repository(PEOPLE_QUERY, { owner, repo, query });
    return repository && toPeople(repository);
  }

  /** Answers who is assigned afterwards: GitHub silently leaves out someone it doesn't accept. */
  async setAssignee(item: PrRef, login: string, on: boolean): Promise<string[]> {
    const data = await this.request(on ? "POST" : "DELETE", `${repoPath(item.owner, item.repo)}/issues/${item.number}/assignees`, { assignees: [login] });
    return list(data, "assignees").map((a) => str(a, "login"));
  }

  /** Asks someone to review, or takes that back. Answers who is asked afterwards. */
  async setReviewer(pr: PrRef, login: string, on: boolean): Promise<string[]> {
    const data = await this.request(on ? "POST" : "DELETE", `${repoPath(pr.owner, pr.repo)}/pulls/${pr.number}/requested_reviewers`, { reviewers: [login] });
    return list(data, "requested_reviewers").map((r) => str(r, "login"));
  }

  /** Closing a pull request this way never merges it. */
  async setState(item: PrRef, kind: "issue" | "pull", state: "open" | "closed"): Promise<void> {
    await this.request("PATCH", `${repoPath(item.owner, item.repo)}/${kind === "pull" ? "pulls" : "issues"}/${item.number}`, { state });
  }

  /** Makes a pull request a draft, or ready for review. `id` is GitHub's own, as in ManagedItem. */
  setDraft(id: string, draft: boolean): Promise<void> {
    return this.mutate(draft ? TO_DRAFT : TO_READY, { id });
  }

  /** The whole title and description, of an issue or a pull request. */
  async getText(item: PrRef): Promise<ItemText> {
    return textOf(await this.request("GET", `${repoPath(item.owner, item.repo)}/issues/${item.number}`));
  }

  async setText(item: PrRef, kind: "issue" | "pull", text: Partial<ItemText>): Promise<ItemText> {
    return textOf(await this.request("PATCH", `${repoPath(item.owner, item.repo)}/${kind === "pull" ? "pulls" : "issues"}/${item.number}`, text));
  }

  /** A comment by its id in PullComment, and the number it is on. Null when it is gone, or isn't one that can be changed. */
  async getComment(owner: string, repo: string, id: string): Promise<{ author: string; body: string; number: number } | null> {
    const path = commentPath(owner, repo, id);
    const data = path && (await this.orNull(path, [404]));
    if (!data) return null;
    const { issue_url, pull_request_url } = data as { issue_url?: unknown; pull_request_url?: unknown };
    const { author, body } = comment("", data, "created_at");
    return { author, body, number: Number(String(issue_url ?? pull_request_url).split("/").pop()) };
  }

  async editComment(owner: string, repo: string, id: string, body: string): Promise<void> {
    await this.request("PATCH", commentPath(owner, repo, id) ?? "", { body });
  }

  async deleteComment(owner: string, repo: string, id: string): Promise<void> {
    await this.request("DELETE", commentPath(owner, repo, id) ?? "");
  }

  /** Adds the user's reaction to a comment, or takes it back. Neither twice. */
  async react(owner: string, repo: string, id: string, content: Reaction, on: boolean): Promise<void> {
    const path = `${commentPath(owner, repo, id) ?? ""}/reactions`;
    // GitHub answers with the one that is there when the user had given it already. That tells its id.
    const given = await this.request("POST", path, { content });
    if (!on) await this.request("DELETE", `${path}/${num(given, "id")}`);
  }

  async setLocked(item: PrRef, locked: boolean): Promise<void> {
    await this.request(locked ? "PUT" : "DELETE", `${repoPath(item.owner, item.repo)}/issues/${item.number}/lock`);
  }

  /** The open ones, the next that is due first. */
  async listMilestones(owner: string, repo: string): Promise<Milestone[]> {
    const data = await this.request("GET", `${repoPath(owner, repo)}/milestones?state=open&sort=due_on&per_page=100`);
    return (Array.isArray(data) ? data : []).map((m) => ({ number: num(m, "number"), title: str(m, "title") }));
  }

  /** Answers which one it has afterwards: GitHub silently ignores people who may not set it. */
  async setMilestone(item: PrRef, milestone: number | null): Promise<number | null> {
    const data = await this.request("PATCH", `${repoPath(item.owner, item.repo)}/issues/${item.number}`, { milestone });
    const { milestone: now } = data as { milestone?: { number?: unknown } | null };
    return typeof now?.number === "number" ? now.number : null;
  }

  /** Workflow runs for one commit that wait for a maintainer's approval. */
  async listWaitingRuns(owner: string, repo: string, sha: string): Promise<WaitingRun[]> {
    const data = await this.request("GET", `${repoPath(owner, repo)}/actions/runs?head_sha=${seg(sha)}&status=action_required&per_page=100`);
    return toWaitingRuns(list(data, "workflow_runs"));
  }

  async approveRun(owner: string, repo: string, runId: number): Promise<void> {
    await this.request("POST", `${repoPath(owner, repo)}/actions/runs/${runId}/approve`);
  }

  /** Null when there is no such issue, or the user can't see it. */
  async getIssue(owner: string, repo: string, number: number): Promise<IssueDetail | null> {
    const { json, headers } = await this.send("POST", "/graphql", { query: ISSUE_QUERY, variables: { owner, repo, number } }, true);
    const { data, errors } = (json ?? {}) as { data?: { repository?: Record<string, unknown> | null } | null; errors?: GraphQLError[] };
    const issue = data?.repository ? toIssueDetail(data.repository) : null;
    if (issue || errors?.some((e) => e.type === "NOT_FOUND")) return issue;
    throw graphQLFailure(errors, headers);
  }

  /** Open pull requests in a project that name a ticket such as WEB-12. */
  async findMentions(owner: string, repo: string, key: string): Promise<Mention[]> {
    if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) throw new Error("not a ticket key");
    const data = (await this.query(MENTIONS_QUERY, { search: `repo:${owner}/${repo} is:pr is:open "${key}"` })) as { search: Record<string, unknown> };
    return toMentions(data.search, key);
  }

  /** Issues of the same project, open or closed, whose titles are about the same thing. One search, or none when the title says too little. */
  async findSimilar(owner: string, repo: string, number: number, title: string): Promise<SimilarIssue[]> {
    const words = tellingWords(title, [owner, repo]);
    if (words.length < 2) return [];
    const data = (await this.query(SIMILAR_QUERY, { search: similarSearch(owner, repo, words) })) as { search: Record<string, unknown> };
    return toSimilar(data.search, { owner, repo, number }, words);
  }

  /** The same for several tickets at once. */
  async findManyMentions(tickets: readonly TicketOf[]): Promise<Mention[][]> {
    if (tickets.length === 0) return [];
    const variables = Object.fromEntries(tickets.map((ticket, i) => [`s${i}`, mentionSearch(ticket)]));
    return toManyMentions((await this.query(manyMentionsQuery(tickets.length), variables)) as Record<string, unknown>, tickets);
  }

  /** The open issues of public projects that are assigned to someone. */
  async listAssigned(login: string): Promise<AssignedIssues> {
    const search = `is:issue is:open is:public archived:false assignee:${login} sort:updated-desc`;
    return toAssigned(((await this.query(ASSIGNED_QUERY, { search })) as { search: Record<string, unknown> }).search);
  }

  /** Open pull requests and issues of several projects, under the names asked for. Those GitHub can't show are left out. */
  async countOpen(projects: readonly { owner: string; repo: string }[]): Promise<ProjectCounts[]> {
    if (projects.length === 0) return [];
    const variables = Object.fromEntries(projects.flatMap((p, i) => [[`o${i}`, p.owner], [`r${i}`, p.repo]]));
    const { json, headers } = await this.send("POST", "/graphql", { query: countsQuery(projects.length), variables }, true);
    const { data, errors } = (json ?? {}) as { data?: Record<string, Record<string, unknown> | null> | null; errors?: GraphQLError[] };
    if (!data) throw graphQLFailure(errors, headers);
    return projects.flatMap(({ owner, repo }, i) => {
      const found = data[`p${i}`];
      return found ? [{ ...toCounts(found), owner, repo }] : [];
    });
  }

  /** Looks at many pull requests in one request. Null for each that GitHub can't show whole, and for closed ones. */
  async glance(prs: readonly PrRef[]): Promise<(Glance | null)[]> {
    if (prs.length === 0) return [];
    const variables = Object.fromEntries(prs.flatMap((p, i) => [[`o${i}`, p.owner], [`r${i}`, p.repo], [`n${i}`, p.number]]));
    const { json, headers } = await this.send("POST", "/graphql", { query: glanceQuery(prs.length), variables }, true);
    const { data, errors = [] } = (json ?? {}) as { data?: Record<string, Record<string, unknown> | null> | null; errors?: (GraphQLError & { path?: unknown[] })[] };
    if (!data || errors.some((e) => e.type === "RATE_LIMITED")) throw graphQLFailure(errors, headers);
    // A part that is missing would look like a pull request without checks.
    return prs.map((_, i) => (errors.some((e) => !e.path || e.path[0] === `p${i}`) ? null : toGlance(data[`p${i}`])));
  }

  /** Someone's own public projects, most recently pushed first. Forks and archived ones are left out. */
  async listOwnProjects(login: string): Promise<{ owner: string; repo: string }[]> {
    const data = await this.request("GET", `/users/${seg(login)}/repos?type=owner&sort=pushed&per_page=50`);
    if (!Array.isArray(data)) throw new GitHubError("unexpected response: not a list", 0);
    return data
      .filter((r: { fork?: unknown; archived?: unknown; private?: unknown }) => r.fork === false && r.archived === false && r.private === false)
      .map((r) => ({ owner: str(obj(r, "owner"), "login"), repo: str(r, "name") }));
  }

  /** Null when no person has this name. Organisations and bots are no people to GitHub. */
  async getPerson(login: string): Promise<ProfilePerson | null> {
    let parts = Object.keys(PERSON_PARTS);
    for (;;) {
      const { json, headers } = await this.send("POST", "/graphql", { query: personQuery(parts), variables: { login } }, true);
      const { data, errors = [] } = (json ?? {}) as { data?: { user?: Record<string, unknown> | null } | null; errors?: (GraphQLError & { path?: unknown[] })[] };
      if (data?.user) return toPerson(data.user);
      if (errors.some((e) => e.type === "NOT_FOUND")) return null;
      // One part that this token may not read can cost the whole answer, so ask again without it.
      const allowed = parts.filter((part) => !errors.some((e) => e.type === "FORBIDDEN" && e.path?.[1] === part));
      if (allowed.length === parts.length) throw graphQLFailure(errors, headers);
      parts = allowed;
    }
  }

  /** Someone's last year, day by day. Null when GitHub doesn't show it. */
  async getContributions(login: string): Promise<Contributions | null> {
    const data = (await this.query(CONTRIBUTIONS_QUERY, { login })) as { user?: Record<string, unknown> | null };
    return data.user ? toContributions(data.user) : null;
  }

  /** Someone's public pull requests since a day such as 2026-01-31, and the projects of others that merged them. */
  async getPullWork(login: string, since: string, maxPages = 3): Promise<PullWork> {
    if (!/^[a-z\d][a-z\d_-]*$/i.test(login) || !/^\d{4}-\d\d-\d\d$/.test(since)) throw new Error("not a GitHub name and a day");
    const searches = pullWorkSearches(login, since);
    const pages: Record<string, unknown>[] = [];
    let after: string | null = null;
    do {
      const data = (await this.query(PULL_WORK_QUERY, { ...searches, after })) as Record<string, unknown>;
      pages.push(data);
      const next = obj(obj(data, "elsewhere"), "pageInfo") as { hasNextPage?: unknown };
      after = next.hasNextPage === true ? str(next, "endCursor") : null;
    } while (after && pages.length < maxPages);
    return toPullWork(pages);
  }

  /** Someone's pull requests that public projects merged since a day such as 2026-01-31. */
  async listMergedLately(login: string, since: string): Promise<MergedLately> {
    const search = mergedLatelySearch(login, since);
    return toMergedLately(((await this.query(MERGED_LATELY_QUERY, { search })) as { search: Record<string, unknown> }).search);
  }

  /** The organisations someone shows on their profile. GraphQL would add those the signed-in user knows of. */
  async listPublicOrganizations(login: string): Promise<string[]> {
    const data = await this.request("GET", `/users/${seg(login)}/orgs?per_page=30`);
    if (!Array.isArray(data)) throw new GitHubError("unexpected response: not a list", 0);
    return data.map((o) => str(o, "login"));
  }

  /** Every file a pull request changes, as far as `maxPages` pages of 100 go. */
  async listFiles(pr: PrRef, maxPages = 3): Promise<Comparison> {
    const read = async (page: number) => {
      const { json, headers } = await this.send("GET", `${repoPath(pr.owner, pr.repo)}/pulls/${pr.number}/files?per_page=100&page=${page}`);
      if (!Array.isArray(json)) throw new GitHubError("unexpected response: not a list", 0);
      return { files: json.map(changedFile), headers };
    };
    const first = await read(1);
    const last = lastPage(first.headers);
    const rest = await Promise.all(Array.from({ length: Math.min(last, maxPages) - 1 }, (_, i) => read(i + 2)));
    return { files: [first, ...rest].flatMap(({ files }) => files), truncated: last > maxPages };
  }

  /** Posts a review as the user, on the commit they read. Answers its address. */
  async createReview(pr: PrRef, review: { event: "APPROVE" | "REQUEST_CHANGES" | "COMMENT"; body: string; commitId: string; comments?: LineComment[] }): Promise<string> {
    const comments = review.comments ?? [];
    const data = await this.request("POST", `${repoPath(pr.owner, pr.repo)}/pulls/${pr.number}/reviews`, {
      event: review.event,
      commit_id: review.commitId,
      ...(review.body || comments.length > 0 ? { body: review.body } : {}),
      ...(comments.length > 0 ? { comments } : {}),
    });
    return str(data, "html_url");
  }

  /** Comments on the PR's conversation tab. */
  async listIssueComments(pr: PrRef): Promise<PullComment[]> {
    const items = await this.newest(`${repoPath(pr.owner, pr.repo)}/issues/${pr.number}/comments`);
    return items.map((item) => comment("c", item, "created_at"));
  }

  /** Inline comments on the diff. */
  async listReviewComments(pr: PrRef): Promise<PullComment[]> {
    const items = await this.newest(`${repoPath(pr.owner, pr.repo)}/pulls/${pr.number}/comments`);
    return items.map((item) => {
      const { id, in_reply_to_id, path, line, original_line } = item as {
        id?: unknown;
        in_reply_to_id?: unknown;
        path?: unknown;
        line?: unknown;
        original_line?: unknown;
      };
      const at = typeof line === "number" ? line : original_line;
      return {
        ...comment("rc", item, "created_at"),
        // Every reply names the first comment, not the one before it.
        conversation: `rc${String(in_reply_to_id ?? id)}`,
        ...(typeof path === "string" ? { path } : {}),
        ...(typeof at === "number" ? { line: at } : {}),
      };
    });
  }

  async listReviews(pr: PrRef): Promise<PullComment[]> {
    const items = await this.newest(`${repoPath(pr.owner, pr.repo)}/pulls/${pr.number}/reviews`);
    // A pending review is the user's unsent draft, and has no time yet.
    return items
      .filter((item) => (item as { state?: unknown }).state !== "PENDING")
      .map((item) => {
        const { commit_id } = item as { commit_id?: unknown };
        return {
          ...comment("r", item, "submitted_at"),
          reviewState: str(item, "state"),
          ...(typeof commit_id === "string" ? { commitId: commit_id } : {}),
        };
      });
  }

  async listCommits(pr: PrRef): Promise<PullCommit[]> {
    const items = await this.newest(`${repoPath(pr.owner, pr.repo)}/pulls/${pr.number}/commits`);
    return items.map((item) => {
      const { author } = item as { author?: { login?: unknown } | null };
      return {
        sha: str(item, "sha"),
        author: typeof author?.login === "string" ? author.login : null,
        at: str(obj(obj(item, "commit"), "committer"), "date"),
      };
    });
  }

  /**
   * Everything that reports on a commit: check runs, commit statuses, and
   * workflows still waiting for a maintainer to approve them (those have no
   * check runs yet).
   */
  async listChecks(owner: string, repo: string, sha: string): Promise<Check[]> {
    const base = repoPath(owner, repo);
    const checks: Check[] = [];
    const [checkRuns, statuses, workflows] = await Promise.all([
      this.everyPage(`${base}/commits/${seg(sha)}/check-runs`, "check_runs"),
      this.everyPage(`${base}/commits/${seg(sha)}/status`, "statuses", [403, 404]),
      this.orNull(`${base}/actions/runs?head_sha=${seg(sha)}&per_page=100`, [403, 404]),
    ]);
    const old = replacedSuites(workflows);
    for (const run of checkRuns.filter((r) => !old.has(suiteOf(r)))) {
      checks.push({ name: str(run, "name"), state: checkState(run), url: link(run, "html_url") });
    }
    for (const status of statuses) {
      const state = str(status, "state");
      checks.push({
        name: str(status, "context"),
        state: state === "success" ? "passed" : state === "pending" ? "running" : "failed",
        url: link(status, "target_url"),
      });
    }
    for (const run of workflows === null ? [] : list(workflows, "workflow_runs")) {
      const { status, conclusion, check_suite_id: suite } = run as { status?: unknown; conclusion?: unknown; check_suite_id?: unknown };
      if (old.has(suite)) continue;
      if (conclusion === "action_required" || status === "waiting") {
        checks.push({ name: str(run, "name"), state: "waiting_approval", url: link(run, "html_url") });
      }
    }
    return checks;
  }

  /** A list inside an answer that says how long it is. Up to `CHECK_PAGES` pages, the rest of them at the same time. */
  private async everyPage(path: string, key: string, missing: number[] = []): Promise<unknown[]> {
    const read = (page: number) => this.orNull(`${path}?per_page=100&page=${page}`, missing);
    const first = await read(1);
    const items = first === null ? [] : list(first, key);
    if (items.length < 100) return items;
    const { total_count } = first as { total_count?: unknown };
    const pages = Math.min(CHECK_PAGES, Math.ceil(Number(total_count ?? CHECK_PAGES * 100) / 100));
    const rest = await Promise.all(Array.from({ length: pages - 1 }, (_, i) => read(i + 2)));
    return [...items, ...rest.flatMap((data) => (data === null ? [] : list(data, key)))];
  }

  /**
   * A list GitHub returns oldest first. When it is longer than `maxPages`, the
   * first page and the newest pages are read, so recent activity is never lost.
   */
  private async newest(path: string, maxPages = 4): Promise<unknown[]> {
    const read = async (page: number) => {
      const { json, headers } = await this.send("GET", `${path}?per_page=100&page=${page}`);
      if (!Array.isArray(json)) throw new GitHubError("unexpected response: not a list", 0);
      return { items: json as unknown[], headers };
    };
    const first = await read(1);
    const last = lastPage(first.headers);
    const pages: number[] = [];
    for (let page = Math.max(2, last - maxPages + 2); page <= last; page++) pages.push(page);
    const rest = await Promise.all(pages.map(read));
    return [first, ...rest].flatMap(({ items }) => items);
  }

  /** A GET that answers null for the given statuses. Rate limits still throw. */
  private async orNull(path: string, statuses: number[]): Promise<unknown> {
    try {
      return await this.request("GET", path);
    } catch (error) {
      if (error instanceof GitHubError && statuses.includes(error.status) && !error.rateLimited) {
        return null;
      }
      throw error;
    }
  }

  /** Reads one repository. Null when it, or what was asked for in it, doesn't exist. Parts the user may not see are left empty. */
  private async repository(query: string, variables: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    const { json, headers } = await this.send("POST", "/graphql", { query, variables }, true);
    const { data, errors } = (json ?? {}) as { data?: { repository?: Record<string, unknown> | null } | null; errors?: GraphQLError[] };
    if (data?.repository) return data.repository;
    if (errors?.some((e) => e.type === "NOT_FOUND")) return null;
    throw graphQLFailure(errors, headers);
  }

  /** A GraphQL read. GitHub reports most of its failures with status 200. */
  private async query(query: string, variables: Record<string, unknown>): Promise<unknown> {
    const { json, headers } = await this.send("POST", "/graphql", { query, variables }, true);
    const { data, errors } = (json ?? {}) as { data?: unknown; errors?: GraphQLError[] };
    if (data && !errors?.length) return data;
    throw graphQLFailure(errors, headers);
  }

  private async request(method: string, path: string, body?: unknown): Promise<unknown> {
    return (await this.send(method, path, body)).json;
  }

  /** Reads are tried again after a brief failure on GitHub's side. Writes never are: the first one may have worked. */
  private async send(method: string, path: string, body?: unknown, isRead = method === "GET"): Promise<{ json: unknown; text: string; headers: Headers }> {
    for (let tries = 1; ; tries++) {
      try {
        return await this.sendOnce(method, path, body);
      } catch (error) {
        const status = error instanceof GitHubError ? error.status : 0;
        // No answer has already cost the caller a long wait, so it gets one more try, not two.
        const most = status >= 500 ? 3 : status === 0 ? 2 : 1;
        if (!isRead || tries >= most) throw error;
        await new Promise((done) => setTimeout(done, this.retryDelayMs * tries));
      }
    }
  }

  private async sendOnce(method: string, path: string, body?: unknown): Promise<{ json: unknown; text: string; headers: Headers }> {
    const response = await this.doFetch(this.baseUrl + path, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "PRPocket",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text().catch(() => {
      // Cut off halfway, or too slow. Like no answer at all, this says nothing about whether a write worked.
      throw new GitHubError(`GitHub ${method} ${path} did not finish its answer`, 0);
    });
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    if (!response.ok) {
      const detail = (json as { message?: unknown } | null)?.message;
      const exhausted = response.headers.get("x-ratelimit-remaining") === "0";
      const limited =
        response.status === 429 ||
        (response.status === 403 && (exhausted || response.headers.has("retry-after") || /rate limit/i.test(String(detail))));
      // The message never includes the token or request headers.
      throw new GitHubError(
        `GitHub ${method} ${path} failed (${response.status}): ${limited ? "rate limit reached" : typeof detail === "string" ? detail : "no details"}`,
        response.status,
        limited ? { retryAfter: secondsToWait(response.headers) } : undefined,
      );
    }
    return { json, text, headers: response.headers };
  }
}

interface GraphQLError {
  type?: unknown;
  message?: unknown;
}

function graphQLFailure(errors: GraphQLError[] | undefined, headers: Headers): GitHubError {
  const limited = errors?.some((e) => e.type === "RATE_LIMITED" || /rate limit/i.test(String(e.message)));
  return new GitHubError(
    `GitHub GraphQL failed: ${limited ? "rate limit reached" : String(errors?.[0]?.message ?? "no details").slice(0, 300)}`,
    0,
    limited ? { retryAfter: secondsToWait(headers) } : undefined,
  );
}

/** Pages can overlap when a PR changes while they are read. The last one found wins. */
const unique = (pulls: FoundPull[]): FoundPull[] =>
  [...new Map(pulls.map((p) => [`${p.owner}/${p.repo}#${p.number}`, p])).values()];

function changedFile(data: unknown): ChangedFile {
  const { patch, sha, previous_filename: from } = data as { patch?: unknown; sha?: unknown; previous_filename?: unknown };
  return {
    path: str(data, "filename"),
    additions: num(data, "additions"),
    deletions: num(data, "deletions"),
    status: str(data, "status"),
    ...(typeof sha === "string" ? { sha } : {}),
    ...(typeof from === "string" ? { from } : {}),
    ...(typeof patch === "string" ? { patch } : {}),
  };
}

/** How many pages a list has. Only the number is taken from the header, so the token stays on baseUrl. */
const lastPage = (headers: Headers): number => Number(/[?&]page=(\d+)[^>]*>;\s*rel="last"/.exec(headers.get("link") ?? "")?.[1] ?? 1);

/** How long a rate limit lasts, from the headers that came with it. */
function secondsToWait(headers: Headers): number {
  const wait = Number(headers.get("retry-after") ?? Number.NaN);
  const reset = Number(headers.get("x-ratelimit-reset") ?? Number.NaN);
  const exhausted = headers.get("x-ratelimit-remaining") === "0";
  const seconds = !Number.isNaN(wait) ? wait : exhausted && !Number.isNaN(reset) ? Math.ceil(reset - Date.now() / 1000) : 60;
  return Math.max(1, seconds);
}

const suiteOf = (checkRun: unknown): unknown => (checkRun as { check_suite?: { id?: unknown } | null }).check_suite?.id;

/**
 * The suites of workflows that ran again for the same commit, for instance because the pull request was
 * reopened. GitHub still lists what the earlier run found, but only the newest one counts.
 */
function replacedSuites(workflows: unknown): Set<unknown> {
  const newest = new Map<string, { id: number; suite: unknown }>();
  const old = new Set<unknown>();
  for (const run of workflows === null ? [] : list(workflows, "workflow_runs")) {
    const { id, workflow_id: workflow, event, head_branch: branch, check_suite_id: suite } = run as Record<string, unknown>;
    if (typeof id !== "number" || !workflow || !suite) continue;
    // One started by a push and one by a pull request both count.
    const key = JSON.stringify([workflow, event, branch]);
    const other = newest.get(key);
    if (!other || other.id < id) newest.set(key, { id, suite });
    if (other) old.add(other.id < id ? other.suite : suite);
  }
  return old;
}

const known = (outside: string | null): FailedCheck => (outside ? { outside } : {});

function checkState(run: unknown): Check["state"] {
  const { status, conclusion, app } = run as { status?: unknown; conclusion?: unknown; app?: { slug?: unknown } | null };
  if (status === "waiting") return "waiting_approval";
  if (status !== "completed") return "running";
  if (conclusion === "success" || conclusion === "neutral" || conclusion === "skipped") return "passed";
  // From Actions this means "approve me"; other apps (DCO, say) use it for "you must fix this".
  if (conclusion === "action_required" && app?.slug === "github-actions") return "waiting_approval";
  return "failed";
}

const textOf = (data: unknown): ItemText => {
  const { body } = data as { body?: unknown };
  return { title: str(data, "title"), body: typeof body === "string" ? body : "" };
};

/** Where a comment is, by its id in PullComment. Null for a review, which is no comment to GitHub. */
function commentPath(owner: string, repo: string, id: string): string | null {
  const [, kind, number] = /^(rc|c)(\d{1,20})$/.exec(id) ?? [];
  return kind ? `${repoPath(owner, repo)}/${kind === "rc" ? "pulls" : "issues"}/comments/${number}` : null;
}

function reactionsOf(item: unknown): Pick<PullComment, "reactions"> {
  const counts = (item as { reactions?: Record<string, unknown> | null }).reactions ?? {};
  const given = REACTIONS.flatMap((name) => (typeof counts[name] === "number" && counts[name] > 0 ? [[name, counts[name]] as const] : []));
  return given.length > 0 ? { reactions: Object.fromEntries(given) } : {};
}

function comment(prefix: string, item: unknown, timeKey: string): PullComment {
  const { id, user, body } = item as { id?: unknown; user?: { login?: unknown; type?: unknown } | null; body?: unknown };
  const author = typeof user?.login === "string" ? user.login : "";
  return {
    id: `${prefix}${String(id)}`,
    author,
    isBot: user?.type === "Bot" || author.endsWith("[bot]"),
    body: typeof body === "string" ? body : "",
    url: str(item, "html_url"),
    at: str(item, timeKey),
    ...reactionsOf(item),
  };
}

function list(data: unknown, key: string): unknown[] {
  const value = (data as Record<string, unknown> | null)?.[key];
  if (!Array.isArray(value)) throw new GitHubError(`unexpected response: ${key} is missing`, 0);
  return value;
}

function num(data: unknown, key: string): number {
  const value = (data as Record<string, unknown> | null)?.[key];
  if (typeof value !== "number") throw new GitHubError(`unexpected response: ${key} is missing`, 0);
  return value;
}

/** A link set by whoever reported the check, so only web addresses are passed on. */
function link(data: unknown, key: string): string {
  const value = (data as Record<string, unknown> | null)?.[key];
  return typeof value === "string" && /^https?:\/\//i.test(value) ? value : "";
}

function obj(data: unknown, key: string): unknown {
  const value = (data as Record<string, unknown> | null)?.[key];
  if (value === null || typeof value !== "object") throw new GitHubError(`unexpected response: ${key} is missing`, 0);
  return value;
}

function str(data: unknown, key: string): string {
  const value = (data as Record<string, unknown> | null)?.[key];
  if (typeof value !== "string" || !value) throw new GitHubError(`unexpected response: ${key} is missing`, 0);
  return value;
}
