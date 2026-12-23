// Reading and reviewing pull requests other people opened.
import { GitHubError } from "../../../packages/github/src/index.ts";
import { noteFor } from "../../../packages/github/src/staged.ts";
import { ApiError } from "./errors.ts";
import { livePull, storedPr, type InboxDeps, type PrRow, type User } from "./inbox.ts";

export interface PrFiles {
  headSha: string;
  files: { path: string; patch?: string; additions: number; deletions: number }[];
  truncated: boolean;
  url: string;
}

export const MAX_REVIEW = 10_000;
const MAX_PATCH = 20_000;
const MAX_PATCHES = 200_000;
const EVENTS = { approve: "APPROVE", request_changes: "REQUEST_CHANGES", comment: "COMMENT" } as const;

/** Looks a PR up for work that changes its branch, which only its author may start. */
export const ownPrOnly =
  (getRow: (userId: string, id: string) => Promise<PrRow | null>) =>
  async (userId: string, prId: string): Promise<PrRow | null> => {
    const row = await getRow(userId, prId);
    if (row?.role === "reviewer") {
      throw new ApiError("invalid_request", "Someone else opened this pull request, so PRPocket can't change its branch. You can review it.");
    }
    return row;
  };

/** The whole change, with the commit it belongs to. */
export async function getFiles(deps: InboxDeps, user: User, id: string): Promise<PrFiles> {
  const row = await storedPr(deps, user, id);
  const github = await deps.github();
  let pull = await livePull(deps, user, github, row);
  // GitHub lists the files of whatever the PR is at, so a push in between would mix two versions.
  for (let tries = 1; tries <= 2; tries++) {
    const { files: all, truncated: cutOff } = await github.listFiles(row);
    const after = await livePull(deps, user, github, row);
    if (after.headSha !== pull.headSha) {
      pull = after;
      continue;
    }
    let budget = MAX_PATCHES;
    let truncated = cutOff;
    const files = all.map(({ patch, ...changed }) => {
      const { path, additions, deletions } = changed;
      const file = { path, additions, deletions, ...noteFor(changed) };
      if (patch === undefined || patch.length > MAX_PATCH || patch.length > budget) {
        truncated = true;
        return file;
      }
      budget -= patch.length;
      return { ...file, patch };
    });
    return { headSha: pull.headSha, files, truncated, url: `${pull.url}/files` };
  }
  throw new ApiError("branch_moved", "This pull request is changing right now. Try again in a moment.");
}

/** Posts a review on GitHub as the user, for exactly the commit they read. */
export async function submitReview(
  deps: InboxDeps,
  user: User,
  id: string,
  input: { event?: unknown; body?: unknown; headSha?: unknown },
): Promise<{ url: string }> {
  const { event, headSha } = input;
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (event !== "approve" && event !== "request_changes" && event !== "comment") {
    throw new ApiError("invalid_request", "event must be approve, request_changes or comment");
  }
  if (typeof headSha !== "string" || !headSha) throw new ApiError("invalid_request", "headSha is required");
  if (!body && event !== "approve") throw new ApiError("invalid_request", "Write what you want to say first.");
  if (body.length > MAX_REVIEW) throw new ApiError("invalid_request", `Keep it under ${MAX_REVIEW} characters.`);

  const row = await storedPr(deps, user, id);
  if (row.role === "author") throw new ApiError("invalid_request", "GitHub doesn't let you review your own pull request.");
  const github = await deps.github();
  const pull = await livePull(deps, user, github, row);
  if (pull.headSha !== headSha) {
    throw new ApiError("branch_moved", "This pull request changed since you read it. Look at the new version before you review it.");
  }
  try {
    return { url: await github.createReview(row, { event: EVENTS[event], body, commitId: headSha }) };
  } catch (error) {
    throw reviewFailure(error, `${row.owner}/${row.repo}`);
  }
}

function reviewFailure(error: unknown, repo: string): unknown {
  if (!(error instanceof GitHubError) || error.rateLimited || error.status === 401) return error;
  console.error("review refused:", error.message);
  // The pull request was just read, so 404 also means GitHub won't let PRPocket write there.
  if (error.status === 403 || error.status === 404) {
    return new ApiError(
      "setup_incomplete",
      `To post reviews from here, PRPocket's GitHub App must be installed on ${repo}. You can still review it on GitHub.`,
    );
  }
  if (error.status === 422) {
    return new ApiError("invalid_request", "GitHub didn't accept this review. Reload the pull request and try again, or review it on GitHub.");
  }
  // Without a clear refusal the review may be there, and sending it again would post it twice.
  return new ApiError("github_error", "GitHub didn't confirm the review. Check the pull request on GitHub before you send it again.");
}
