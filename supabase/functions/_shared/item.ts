// One issue or pull request of a public project, with what the user may do to it.
import type { GitHubRest } from "../../../packages/github/src/index.ts";
import type { ManagedItem } from "../../../packages/github/src/manage.ts";
import { ApiError } from "./errors.ts";
import { checked, type ProjectRef } from "./projects.ts";

export type Item = ManagedItem & ProjectRef & { number: number };

export async function read(github: Pick<GitHubRest, "getManaged">, project: ProjectRef, number: number): Promise<Item> {
  const { owner, repo } = checked(project);
  const found = await github.getManaged(owner, repo, number);
  if (!found || found.isPrivate) throw new ApiError("not_found", "no such issue or pull request");
  return { ...found, owner, repo, number };
}

export const teamOnly = (what: string) => new ApiError("invalid_request", `Only the project's team can ${what}.`);
