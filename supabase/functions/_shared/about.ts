// What a run was about, which must be known long after the pull request is closed and forgotten.
import type { RunRow } from "./runs.ts";

export interface RunAbout {
  kind: "pr" | "issue";
  owner: string;
  repo: string;
  /** Missing on an old run whose pull request is gone. `owner` and `repo` are then the user's fork. */
  number?: number;
  /** The key of a Jira ticket, in place of a number. */
  ticket?: string;
  title?: string;
}

function aboutOf({ about, handle }: Pick<RunRow, "about" | "handle">): RunAbout | undefined {
  if (about) return about;
  if (!handle) return undefined;
  const [, owner, repo, number, ticket] = /^([^/# ]+)\/([^/# ]+)(?:#(\d+)| ([A-Z]\w*-\d+))$/.exec(handle.issue ?? handle.pull ?? "") ?? [];
  if (ticket) return { kind: "issue", owner, repo, ticket };
  if (number) return { kind: handle.issue ? "issue" : "pr", owner, repo, number: Number(number) };
  return { kind: "pr", owner: handle.head.owner, repo: handle.head.repo };
}

/** The part of a run's view that says where it belongs. `branch` is where a push goes. */
export function placeOf(run: Pick<RunRow, "about" | "handle">): { about?: RunAbout; issue?: string; branch?: string } {
  const about = aboutOf(run);
  return {
    ...(about ? { about } : {}),
    ...(about?.kind === "issue" ? { issue: `${about.owner}/${about.repo}${about.ticket ? ` ${about.ticket}` : `#${about.number}`}` } : {}),
    ...(run.handle && !run.handle.pull ? { branch: run.handle.head.branch } : {}),
  };
}
