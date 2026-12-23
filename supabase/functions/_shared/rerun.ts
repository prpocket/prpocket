// Running a pull request's failed checks again when its code was not the reason. GitHub lets only
// a project's own people restart them. For everyone else, a push is what starts checks, so the
// last commit is saved again with the same files, in the repository the PR came from.
import type { GitHubRest } from "../../../packages/github/src/index.ts";
import { ApiError } from "./errors.ts";
import { hasOthersWork, moved, type OneCommitGitHub, replaceTip } from "./one-commit.ts";
import type { RunDeps } from "./runs.ts";

export type RerunGitHub = OneCommitGitHub & Pick<GitHubRest, "rerunFailed">;

/** `started: false`: GitHub refused, and nothing happened. The user can then ask for the push. */
export async function rerunChecks(
  deps: { pr: RunDeps["pr"]; store: Pick<RunDeps["store"], "activeFor">; github: () => Promise<RerunGitHub> },
  userId: string,
  prId: string,
  body: { headSha?: unknown; push?: unknown },
): Promise<{ started: boolean; headSha: string }> {
  const row = /^[0-9a-f-]{36}$/i.test(prId) ? await deps.pr(userId, prId) : null;
  if (!row) throw new ApiError("not_found", "no such pull request");
  const seen = typeof body.headSha === "string" ? body.headSha : "";
  if (!seen) throw new ApiError("invalid_request", "headSha is required");
  const github = await deps.github();
  const pull = await github.getPull(row);
  if (!pull.open) throw new ApiError("not_found", "This pull request is no longer open.");
  if (pull.headSha !== seen) throw moved();
  if (body.push !== true) return { started: await github.rerunFailed(row.owner, row.repo, seen), headSha: seen };

  // Moving the branch would make the change Claude is preparing impossible to push.
  if ((await deps.store.activeFor(userId, [prId])).length > 0) {
    throw new ApiError("run_active", "There is an AI run on this PR. Finish or discard it first.");
  }
  if (!pull.head || !pull.baseBranch) throw new ApiError("invalid_request", "The repository this PR came from no longer exists.");
  const [tip, login, found] = await Promise.all([github.getBranchSha(pull.head), github.getLogin(), github.branchCommits(row, pull.baseBranch, seen)]);
  if (tip !== seen) throw moved();
  const last = found?.commits.find((c) => c.sha === seen);
  if (!last || !login || hasOthersWork([last], login)) {
    throw new ApiError("invalid_request", "PRPocket can't safely save the last commit again. It may be by someone else, or GitHub did not list it. Push any new commit to run the checks.");
  }
  return { started: true, headSha: await replaceTip(github, pull.head, seen, last) };
}
