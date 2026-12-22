// Brings a PR's branch up to date by merging the original project's latest code into it,
// inside the repository the PR came from. That is a normal push, so its checks run again.
import { GitHubError, type GitHubRest } from "../../../packages/github/src/index.ts";
import { ApiError } from "./errors.ts";
import type { RunDeps, RunStore } from "./runs.ts";

export type UpdateGitHub = Pick<GitHubRest, "getPull" | "getBranchSha" | "mergeInto">;

export async function updateBranch(
  deps: { pr: RunDeps["pr"]; store: Pick<RunStore, "activeFor">; github: () => Promise<UpdateGitHub> },
  userId: string,
  prId: string,
): Promise<{ updated: boolean }> {
  const row = /^[0-9a-f-]{36}$/i.test(prId) ? await deps.pr(userId, prId) : null;
  if (!row) throw new ApiError("not_found", "no such pull request");
  // Moving the branch would make the change Claude is preparing impossible to push.
  if ((await deps.store.activeFor(userId, [prId])).length > 0) {
    throw new ApiError("run_active", "Claude has a run on this PR. Finish or discard it first.");
  }
  const github = await deps.github();
  const pull = await github.getPull(row);
  if (!pull.open) throw new ApiError("not_found", "This pull request is no longer open.");
  if (!pull.head || !pull.baseBranch) throw new ApiError("invalid_request", "The repository this PR came from no longer exists.");
  const { owner, repo, branch } = pull.head;
  const sha = await github.getBranchSha({ owner: row.owner, repo: row.repo, branch: pull.baseBranch });
  if (!sha) throw new ApiError("invalid_request", `${row.owner}/${row.repo} has no ${pull.baseBranch} branch.`);
  try {
    // Not the fork's own base branch: that one can be old, and it holds PRPocket's workflow.
    return { updated: await github.mergeInto(pull.head, sha, `Merge branch '${pull.baseBranch}' of ${row.owner}/${row.repo} into ${branch}`) };
  } catch (error) {
    if (!(error instanceof GitHubError) || error.rateLimited) throw error;
    if (error.status === 409) {
      throw new ApiError("invalid_request", "The latest code conflicts with this PR. Ask Claude to resolve the merge conflict.");
    }
    if (error.status === 403 || error.status === 404) {
      throw new ApiError("setup_incomplete", `PRPocket can't push to ${owner}/${repo}. Give its GitHub App access to that repository, then try again.`);
    }
    throw error;
  }
}
