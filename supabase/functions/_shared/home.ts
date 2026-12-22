// Where Claude runs for a pull request: always in a repository of the user's own account.
import type { GitHubRest } from "../../../packages/github/src/index.ts";
import type { PrRow } from "./inbox.ts";

export interface Home {
  owner: string;
  repo: string;
}

/** For someone else's PR: the project itself when it is the user's, or else their fork of it. Null when they have none. */
export async function readingHome(github: Pick<GitHubRest, "findFork">, row: Pick<PrRow, "owner" | "repo">, login: string): Promise<Home | null> {
  if (row.owner.toLowerCase() === login.toLowerCase()) return { owner: row.owner, repo: row.repo };
  return github.findFork({ owner: row.owner, repo: row.repo }, login);
}
