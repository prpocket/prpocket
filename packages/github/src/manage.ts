// What a maintainer can set on one issue or pull request, and the workflow runs that wait for them.
import { canTriage } from "./labels.ts";

export interface Person {
  login: string;
  name?: string;
}

export interface ManagedItem {
  isPrivate: boolean;
  kind: "issue" | "pull";
  author: string;
  state: "open" | "closed" | "merged";
  /** Whether the user is on the project's team. */
  canTriage: boolean;
  /** Whether they may start checks that wait for approval, which takes write access. */
  canApprove: boolean;
  canClose: boolean;
  canReopen: boolean;
  assignees: Person[];
  /** The rest is only for pull requests. People asked to review who haven't yet, without teams and bots. */
  requested: Person[];
  /** Who GitHub thinks knows this code. */
  suggested: Person[];
  headSha?: string;
}

/** A workflow run that starts only once a maintainer allows it. */
export interface WaitingRun {
  id: number;
  name: string;
  url: string;
}

const PEOPLE = "nodes { login name }";
export const MANAGE_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    isPrivate isArchived viewerPermission
    issueOrPullRequest(number: $number) {
      __typename
      ... on Issue { state viewerDidAuthor viewerCanReopen author { login } assignees(first: 20) { ${PEOPLE} } }
      ... on PullRequest {
        state viewerDidAuthor viewerCanReopen headRefOid author { login } assignees(first: 20) { ${PEOPLE} }
        reviewRequests(first: 50) { nodes { requestedReviewer { ... on User { login name } } } }
        suggestedReviewers { reviewer { login name } }
      }
    }
  }
}`;

export const PEOPLE_QUERY = `query($owner: String!, $repo: String!, $query: String!) {
  repository(owner: $owner, name: $repo) { isPrivate assignableUsers(first: 20, query: $query) { ${PEOPLE} } }
}`;

type Raw = Record<string, any>;
const list = (value: unknown): Raw[] => (Array.isArray(value) ? value : []).filter((n) => n !== null && typeof n === "object");
/** Leaves out what has no login, such as a team. */
const people = (found: Raw[]): Person[] =>
  found.filter((p) => typeof p?.login === "string").map((p) => ({ login: p.login, ...(typeof p.name === "string" && p.name.trim() ? { name: p.name.trim() } : {}) }));

/** From MANAGE_QUERY's `repository`. Null when nothing has this number. */
export function toManagedItem(repository: Raw): ManagedItem | null {
  const item = repository.issueOrPullRequest as Raw | null;
  if (!item) return null;
  const team = canTriage(repository.viewerPermission) && repository.isArchived !== true;
  const state = item.state === "OPEN" ? "open" : item.state === "MERGED" ? "merged" : "closed";
  return {
    isPrivate: repository.isPrivate !== false,
    kind: item.__typename === "PullRequest" ? "pull" : "issue",
    author: String(item.author?.login ?? "ghost"),
    state,
    canTriage: team,
    canApprove: team && repository.viewerPermission !== "TRIAGE",
    canClose: state === "open" && (team || (item.viewerDidAuthor === true && repository.isArchived !== true)),
    // Whoever opened it can't reopen what a maintainer closed. GitHub knows who closed it.
    canReopen: state === "closed" && (team || item.viewerCanReopen === true),
    assignees: people(list(item.assignees?.nodes)),
    requested: people(list(item.reviewRequests?.nodes).map((r) => r.requestedReviewer)),
    suggested: people(list(item.suggestedReviewers).map((s) => s.reviewer)),
    ...(typeof item.headRefOid === "string" ? { headSha: item.headRefOid } : {}),
  };
}

/** From PEOPLE_QUERY's `repository`. */
export const toPeople = (repository: Raw): { isPrivate: boolean; people: Person[] } => ({
  isPrivate: repository.isPrivate !== false,
  people: people(list(repository.assignableUsers?.nodes)),
});

/** From GitHub's list of runs. Only `pull_request` runs: the other kinds can hold the project's secrets, so they are left to GitHub's own page. */
export const toWaitingRuns = (runs: readonly unknown[]): WaitingRun[] =>
  list(runs)
    .filter((r) => r.conclusion === "action_required" && r.event === "pull_request" && Number.isSafeInteger(r.id))
    .map((r) => ({ id: r.id, name: String(r.name ?? r.path ?? "Workflow"), url: String(r.html_url ?? "") }));
