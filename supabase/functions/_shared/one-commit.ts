// Combining a pull request's commits into one, for projects that ask for that.
// Only `replaceTip` replaces a branch's history, for this and for rerun.ts, so anything uncertain is refused.
import type { HeadRef } from "../../../packages/agents/src/index.ts";
import { GitHubError, type Check, type GitHubRest, type PullDetail } from "../../../packages/github/src/index.ts";
import { type BranchCommit, messageFor } from "../../../packages/github/src/staged.ts";
import { ApiError } from "./errors.ts";
import type { RunDeps } from "./runs.ts";

export interface OneCommit {
  wanted: boolean;
  commits: number;
  message: string;
}

interface Repo {
  owner: string;
  repo: string;
}

export type OneCommitReads = Pick<GitHubRest, "branchCommits" | "contains" | "getFile">;
type Replacing = Pick<GitHubRest, "commitTree" | "replaceBranch">;
export type OneCommitGitHub = OneCommitReads & Replacing & Pick<GitHubRest, "getPull" | "getBranchSha" | "getLogin" | "listChecks">;

/** The one commit that would replace a branch's own commits. */
interface Plan {
  tree: string;
  /** The newest commit of the project's base branch that the branch already has, so the PR's diff stays the same. */
  parent: string;
  message: string;
  commits: BranchCommit[];
}

const CLAUDE_EMAILS = [
  "noreply@anthropic.com",
  "209825114+claude[bot]@users.noreply.github.com",
  // Claude's workflow action uses this one, which GitHub shows as github-actions[bot].
  "41898282+claude[bot]@users.noreply.github.com",
];
/** More merges than this are not worth checking one by one. */
const MAX_MERGED = 20;

const isWork = (commit: BranchCommit): boolean => commit.parents.length < 2;

/** Whether combining would take someone's name off their work. Merges don't count. */
export function hasOthersWork(commits: readonly BranchCommit[], login: string): boolean {
  const me = login.toLowerCase();
  const byMe = (c: BranchCommit) => c.login?.toLowerCase() === me;
  const byClaude = (c: BranchCommit) => c.login === "claude[bot]" || CLAUDE_EMAILS.includes(c.email.toLowerCase());
  const known = new Set([...CLAUDE_EMAILS, ...commits.filter(byMe).map((c) => c.email.toLowerCase())]);
  return commits.filter(isWork).some((c) => {
    if (!byMe(c) && !byClaude(c)) return true;
    return [...c.message.matchAll(/^\s*co-authored-by\s*:(.*)$/gim)].some(([, who]) => {
      const email = /<([^<>\s]+)>\s*$/.exec(who)?.[1].toLowerCase() ?? "";
      return !known.has(email) && email.replace(/^\d+\+/, "") !== `${me}@users.noreply.github.com`;
    });
  });
}

/** Null when the commits may not be combined, or when that can't be told for certain. */
async function planFor(github: OneCommitReads, project: Repo, base: string, tip: string, login: string): Promise<Plan | null> {
  const found = await github.branchCommits(project, base, tip);
  const last = found?.commits.find((c) => c.sha === tip);
  if (!found || !last || !login) return null;
  const { commits, mergeBase } = found;
  const first = commits.find(isWork);
  if (!first || hasOthersWork(commits, login)) return null;

  // Where the branch started and everything it merged later. All must be part of the
  // merge base, or two histories cross and there is no single commit to build on.
  const own = new Set(commits.map((c) => c.sha));
  const shared = [...new Set(commits.flatMap((c) => c.parents))].filter((sha) => !own.has(sha));
  if (!shared.includes(mergeBase) || shared.length > MAX_MERGED) return null;
  const older = shared.filter((sha) => sha !== mergeBase);
  const all = await Promise.all(older.map((sha) => github.contains(project.owner, project.repo, mergeBase, sha)));
  return all.every(Boolean) ? { tree: last.tree, parent: mergeBase, message: messageFor([first]), commits } : null;
}

/** Commits the PR has after a normal push, which turns the work on top of `before` into one commit or one merge. */
function countAfterPush({ commits }: Plan, before: string, tip: string): number {
  const bySha = new Map(commits.map((c) => [c.sha, c]));
  const added: BranchCommit[] = [];
  for (let c = bySha.get(tip); c && c.sha !== before; c = bySha.get(c.parents[0])) added.push(c);
  return commits.filter((c) => isWork(c) && !added.includes(c)).length + (added.length > 0 && added.every(isWork) ? 1 : 0);
}

const CHECK_NAME = /\b(single|one|1)[\s_-]*commit\b|\bsquash/i;
const ASKS =
  /\bmore than (one|1) commit\b.{0,80}\bsquash|\bsquash\b.{0,80}\b(single|one|1) commit\b|\b(single|one|1) commit per (pr|pull request)\b/i;
const DOES_NOT_ASK = /\b(not|never|no need|optional|automatically|maintainers?|we|us|when merging|on merge)\b|n['\u2019]t\b|\bsquash(ed)?[- ](and|&)[- ]merg|\bsquash[- ]merg/i;

/** Whether a CONTRIBUTING file clearly tells contributors to squash. */
export const asksForOneCommit = (text: string): boolean =>
  text.slice(0, 200_000).replace(/```[\s\S]*?```/g, "").split(/\r?\n|[.!?](?=\s)/).some((s) => ASKS.test(s) && !DOES_NOT_ASK.test(s));

async function isWanted(github: OneCommitReads, project: Repo, reading: Promise<readonly Check[]>): Promise<boolean> {
  const files = ["CONTRIBUTING.md", ".github/CONTRIBUTING.md", "docs/CONTRIBUTING.md"];
  const [checks, ...texts] = await Promise.all([reading, ...files.map((path) => github.getFile(project.owner, project.repo, path).catch(() => null))]);
  return checks.some((c) => CHECK_NAME.test(c.name)) || texts.some((text) => text !== null && asksForOneCommit(text));
}

/** The offer is an extra: when it can't be worked out, it is left out. */
async function quietly(work: () => Promise<OneCommit | undefined>): Promise<OneCommit | undefined> {
  try {
    return await work();
  } catch (error) {
    console.error("could not look at combining commits:", error instanceof Error ? error.message : error);
    return undefined;
  }
}

/** What to offer on a pull request as it is now. */
export const offerForPull = (
  github: OneCommitReads, project: Repo, pull: Pick<PullDetail, "head" | "baseBranch" | "headSha">, login: string, checks: () => Promise<readonly Check[]>,
): Promise<OneCommit | undefined> =>
  quietly(async () => {
    if (!pull.head || !pull.baseBranch) return undefined;
    const plan = await planFor(github, project, pull.baseBranch, pull.headSha, login);
    const commits = plan?.commits.filter(isWork).length ?? 0;
    if (!plan || commits < 2) return undefined;
    return { wanted: await isWanted(github, project, checks()), commits, message: plan.message };
  });

/** What to offer when pushing Claude's staged work, where `before` is the PR's commit it builds on. */
export const offerForPush = (github: OneCommitGitHub, project: Repo & { number: number }, before: string, staged: string): Promise<OneCommit | undefined> =>
  quietly(async () => {
    const [pull, login] = await Promise.all([github.getPull(project), github.getLogin()]);
    if (!pull.open || !pull.head || !pull.baseBranch) return undefined;
    const plan = await planFor(github, project, pull.baseBranch, staged, login);
    const commits = plan ? countAfterPush(plan, before, staged) : 0;
    if (!plan || commits < 2) return undefined;
    const checks = github.listChecks(project.owner, project.repo, pull.headSha).catch(() => []);
    return { wanted: await isWanted(github, project, checks), commits, message: plan.message };
  });

export const moved = () => new ApiError("branch_moved", "The PR branch changed. Refresh and try again.");

/**
 * Replaces the PR's own commits with one that holds exactly the files of `tip`.
 * `from` is the commit the branch must still be at. Answers the new commit.
 */
export async function combine(github: OneCommitGitHub, project: Repo, pull: PullDetail, from: string, tip: string): Promise<string> {
  if (!pull.open) throw new ApiError("not_found", "This pull request is no longer open.");
  if (!pull.head || !pull.baseBranch) throw new ApiError("invalid_request", "The repository this PR came from no longer exists.");
  // Only ever the PR's own branch.
  const { head } = pull;
  if (!from || (await github.getBranchSha(head)) !== from) throw moved();
  const plan = await planFor(github, project, pull.baseBranch, tip, await github.getLogin());
  if (!plan) {
    throw new ApiError("invalid_request", "PRPocket can't safely combine these commits. Some may be by other people, or GitHub did not list them all.");
  }
  if (plan.commits.filter(isWork).length < 2) throw new ApiError("invalid_request", "This pull request already has one commit.");
  return replaceTip(github, head, from, { tree: plan.tree, parents: [plan.parent], message: plan.message });
}

/** Puts a new commit in place of what the PR's branch has now. `from` is the commit it must still be at. */
export async function replaceTip(github: Replacing, head: HeadRef, from: string, commit: { tree: string; parents: string[]; message: string }): Promise<string> {
  try {
    const sha = await github.commitTree(head, commit);
    await github.replaceBranch(head, from, sha);
    return sha;
  } catch (error) {
    if (!(error instanceof GitHubError)) {
      throw new ApiError("invalid_request", error instanceof Error ? error.message : "could not replace the branch's history");
    }
    if (error.rateLimited || error.status === 401) throw error;
    if (error.status === 409) throw moved();
    console.error("replacing a branch's history failed:", error.message);
    if (/without .{0,20}workflows?.{0,3} permission/i.test(error.message)) {
      throw new ApiError("github_error", "This pull request edits workflow files, which PRPocket may not push. Do this on your computer.");
    }
    if (error.status === 403 || error.status === 404) {
      throw new ApiError("setup_incomplete", `PRPocket can't push to ${head.owner}/${head.repo}. Give its GitHub App access to that repository, then try again.`);
    }
    if (error.status === 0 || error.status >= 500) {
      throw new ApiError("github_error", "GitHub did not say whether the branch was changed. Refresh to see.");
    }
    throw new ApiError("github_error", "GitHub did not replace the branch's history. The branch may be protected against that.");
  }
}

/** Combines the commits a pull request has now. */
export async function squash(
  deps: { pr: RunDeps["pr"]; store: Pick<RunDeps["store"], "activeFor">; github: () => Promise<OneCommitGitHub> },
  userId: string,
  prId: string,
  body: { headSha?: unknown },
): Promise<{ headSha: string }> {
  const row = /^[0-9a-f-]{36}$/i.test(prId) ? await deps.pr(userId, prId) : null;
  if (!row) throw new ApiError("not_found", "no such pull request");
  const seen = typeof body.headSha === "string" ? body.headSha : "";
  if (!seen) throw new ApiError("invalid_request", "headSha is required");
  // Moving the branch would make the change Claude is preparing impossible to push.
  if ((await deps.store.activeFor(userId, [prId])).length > 0) {
    throw new ApiError("run_active", "There is an AI run on this PR. Finish or discard it first.");
  }
  const github = await deps.github();
  const pull = await github.getPull(row);
  if (pull.open && pull.headSha !== seen) throw moved();
  return { headSha: await combine(github, row, pull, seen, seen) };
}
