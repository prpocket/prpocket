// What a project's team does with issues and pull requests: labels, answers, closing.
import { GitHubError, type GitHubRest } from "../../../packages/github/src/index.ts";
import type { Label, LabelChoice } from "../../../packages/github/src/labels.ts";
import { ApiError } from "./errors.ts";
import type { User } from "./inbox.ts";
import { type IssueStore, storedIssue } from "./issues.ts";
import { checked, type ProjectRef } from "./projects.ts";

export const MAX_ANSWER = 10_000;
const MAX_CHANGES = 20;

export type TriageGitHub = Pick<GitHubRest, "getLabels" | "addLabels" | "removeLabel" | "postComment" | "closeIssue">;
export interface TriageDeps {
  issues: Pick<IssueStore, "get">;
  github: () => Promise<TriageGitHub>;
}

async function labelsOf(github: TriageGitHub, project: ProjectRef, number: number): Promise<LabelChoice> {
  const { owner, repo } = checked(project);
  const found = await github.getLabels(owner, repo, number);
  if (!found || found.isPrivate) throw new ApiError("not_found", "no such issue or pull request");
  return found;
}

export async function getLabels(deps: TriageDeps, project: ProjectRef, number: number): Promise<Omit<LabelChoice, "isPrivate">> {
  const { isPrivate: _, ...rest } = await labelsOf(await deps.github(), project, number);
  return rest;
}

/** Changes only what the user changed, so labels someone else set meanwhile stay. */
export async function changeLabels(deps: TriageDeps, project: ProjectRef, number: number, body: { add?: unknown; remove?: unknown }): Promise<{ labels: Label[] }> {
  const names = (value: unknown): string[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > MAX_CHANGES || !value.every((n) => typeof n === "string" && n)) {
      throw new ApiError("invalid_request", `add and remove are lists of up to ${MAX_CHANGES} label names`);
    }
    return [...new Set(value as string[])];
  };
  const [add, remove] = [names(body.add), names(body.remove)];
  const github = await deps.github();
  const { all, on } = await labelsOf(github, project, number);
  const known = new Set(all.map((l) => l.name));
  // GitHub would make a new label out of a name it doesn't know.
  const missing = add.find((name) => !known.has(name));
  if (missing) throw new ApiError("invalid_request", `The project no longer has a label called "${missing}".`);

  const dots = remove.find((name) => name === "." || name === "..");
  if (dots) throw new ApiError("invalid_request", `The label "${dots}" can only be removed on GitHub.`);

  const has = new Set(on);
  const target = { owner: project.owner, repo: project.repo, number };
  const adding = add.filter((name) => !has.has(name));
  try {
    if (adding.length > 0) await github.addLabels(target, adding);
    adding.forEach((name) => has.add(name));
    for (const name of remove.filter((n) => has.has(n))) {
      await github.removeLabel(target, name);
      has.delete(name);
    }
  } catch (error) {
    throw refusal(error, project, "change labels");
  }
  return { labels: all.filter((l) => has.has(l.name)) };
}

/** Posts an answer on an issue as the user. */
export async function answerIssue(deps: TriageDeps, user: User, id: string, input: { body?: unknown }): Promise<{ url: string }> {
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!body) throw new ApiError("invalid_request", "Write your answer first.");
  if (body.length > MAX_ANSWER) throw new ApiError("invalid_request", `Keep it under ${MAX_ANSWER} characters.`);
  const issue = await storedIssue(deps.issues, user.id, id);
  try {
    const { url } = await (await deps.github()).postComment(issue, body);
    return { url };
  } catch (error) {
    throw refusal(error, issue, "answer");
  }
}

export async function closeIssue(deps: TriageDeps, user: User, id: string, { reason }: { reason?: unknown }): Promise<void> {
  if (reason !== "completed" && reason !== "not_planned") throw new ApiError("invalid_request", "reason must be completed or not_planned");
  const issue = await storedIssue(deps.issues, user.id, id);
  try {
    await (await deps.github()).closeIssue(issue, reason);
  } catch (error) {
    throw refusal(error, issue, "close issues");
  }
}

/** What a failed write means for the user. `what` completes "To ... from here". */
export function refusal(error: unknown, { owner, repo }: ProjectRef, what: string): unknown {
  if (!(error instanceof GitHubError) || error.rateLimited || error.status === 401) return error;
  console.error(`could not ${what}:`, error.message);
  if (error.status === 403 || error.status === 404) {
    return new ApiError("setup_incomplete", `GitHub refused this. To ${what} from here, PRPocket's GitHub App must be installed on ${owner}/${repo}, and the project must allow you to. You can still do it on GitHub.`);
  }
  // Without a clear refusal it may have worked.
  return new ApiError("github_error", "GitHub didn't confirm this. Look at it on GitHub before you try again.");
}
