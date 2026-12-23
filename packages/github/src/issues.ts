// One issue with its discussion, and whether someone is already working on it.
import { canTriage } from "./labels.ts";

export interface IssueDetail {
  owner: string;
  repo: string;
  isPrivate: boolean;
  number: number;
  title: string;
  url: string;
  open: boolean;
  /** Whether the user is on the project's team. */
  canTriage: boolean;
  canClose: boolean;
  /** GitHub Markdown. */
  body: string;
  author: string;
  authorIsBot?: boolean;
  createdAt: string;
  labels: { name: string; color: string }[];
  assignees: string[];
  /** Open pull requests that say they close it. */
  pulls: { number: number; url: string; author: string }[];
  /** The newest ones, oldest first. */
  comments: { author: string; isBot: boolean; body: string; at: string; url: string }[];
  totalComments: number;
  defaultBranch: string;
}

export const ISSUE_QUERY = `query($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    name isPrivate viewerPermission owner { login } defaultBranchRef { name }
    issue(number: $number) {
      number title url state body createdAt viewerDidAuthor
      author { __typename login }
      labels(first: 10) { nodes { name color } }
      assignees(first: 10) { nodes { login } }
      closedByPullRequestsReferences(first: 10, includeClosedPrs: false) { nodes { number url state author { login } } }
      comments(last: 30) { totalCount nodes { author { __typename login } body createdAt url } }
    }
  }
}`;

type Raw = Record<string, any>;
const nodes = (value: unknown): Raw[] => (((value as Raw | null)?.nodes ?? []) as (Raw | null)[]).filter((n) => n !== null);
const login = (author: Raw | null | undefined): string => String(author?.login ?? "ghost");

/** From ISSUE_QUERY's `repository`. Null when it has no such issue. */
export function toIssueDetail(repository: Raw): IssueDetail | null {
  const { issue } = repository;
  if (!issue) return null;
  return {
    owner: String(repository.owner.login),
    repo: String(repository.name),
    isPrivate: repository.isPrivate !== false,
    number: Number(issue.number),
    title: String(issue.title),
    url: String(issue.url),
    open: issue.state === "OPEN",
    canTriage: canTriage(repository.viewerPermission),
    canClose: canTriage(repository.viewerPermission) || issue.viewerDidAuthor === true,
    body: String(issue.body ?? ""),
    author: login(issue.author),
    authorIsBot: issue.author?.__typename === "Bot",
    createdAt: String(issue.createdAt),
    labels: nodes(issue.labels).map((l) => ({ name: String(l.name), color: String(l.color) })),
    assignees: nodes(issue.assignees).map(login),
    pulls: nodes(issue.closedByPullRequestsReferences)
      .filter((p) => p.state === "OPEN")
      .map((p) => ({ number: Number(p.number), url: String(p.url), author: login(p.author) })),
    comments: nodes(issue.comments).map((c) => ({
      author: login(c.author), isBot: c.author?.__typename === "Bot", body: String(c.body ?? ""), at: String(c.createdAt), url: String(c.url),
    })),
    totalComments: Number(issue.comments?.totalCount ?? 0),
    defaultBranch: String(repository.defaultBranchRef?.name ?? ""),
  };
}
