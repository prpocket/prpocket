// Everything open in one project, for the people who look after it. One GraphQL
// query, because REST would need several requests for each pull request.
// `reviewDecision` is left out on purpose: on busy projects it alone makes GitHub give up.

/** Who a pull request waits for. "merge": it is ready, and only a maintainer can merge it. */
export type Stage = "merge" | "review" | "author" | "draft";

export interface Label {
  name: string;
  /** Six hex digits, without "#". */
  color: string;
}

export interface BoardPull {
  number: number;
  title: string;
  url: string;
  author: string;
  isBot: boolean;
  /** The author has not had a pull request merged here before. */
  firstTime: boolean;
  stage: Stage;
  /** Why it is in that stage, in a few words. */
  why: string;
  /** When it reached the people it waits for, as well as GitHub can tell. */
  since: string;
  updatedAt: string;
  additions: number;
  deletions: number;
  files: number;
  comments: number;
  labels: Label[];
}

export interface BoardIssue {
  number: number;
  title: string;
  url: string;
  author: string;
  createdAt: string;
  comments: number;
  assigned: boolean;
  /** An open pull request already solves it. */
  hasPull: boolean;
  labels: Label[];
}

export interface IssuePage {
  isPrivate: boolean;
  /** How many match. */
  total: number;
  issues: BoardIssue[];
  next?: string;
}

/** "free": nobody is assigned. "starter": meant for newcomers. */
export type IssueFilter = "free" | "starter";

/** Any of these will do. GitHub's own name, and how projects vary it. "help wanted" can be hard, so it isn't here. */
const STARTER_LABELS = ["good first issue", "good-first-issue", "beginner", "beginner friendly", "easy", "first-timers-only"];

/** For GitHub's IssueFilters. */
export const filterBy = (filter: IssueFilter | null) => (filter === "free" ? { assignee: null } : filter === "starter" ? { labels: STARTER_LABELS } : {});

export interface Board {
  owner: string;
  repo: string;
  url: string;
  isPrivate: boolean;
  totalPulls: number;
  totalIssues: number;
  /** Most recently updated first. */
  pulls: BoardPull[];
  /** Newest first. Only on the first page. */
  issues: BoardIssue[];
  /** Where the next pull requests start. */
  next?: string;
  /** Where the next issues start. */
  nextIssues?: string;
}

export interface ProjectCounts {
  owner: string;
  repo: string;
  openPulls: number;
  openIssues: number;
}

const LABELS = "labels(first: 6) { nodes { name color } }";
const ISSUES = `pageInfo { hasNextPage endCursor }
      nodes {
        number title url createdAt author { login } comments { totalCount } assignees { totalCount } ${LABELS}
        closedByPullRequestsReferences(first: 1, includeClosedPrs: false) { totalCount }
      }`;

export const ISSUES_QUERY = `query($owner: String!, $repo: String!, $after: String, $filter: IssueFilters) {
  repository(owner: $owner, name: $repo) {
    isPrivate
    issues(states: OPEN, first: 30, after: $after, filterBy: $filter, orderBy: { field: CREATED_AT, direction: DESC }) {
      totalCount ${ISSUES}
    }
  }
}`;

export const BOARD_QUERY = `query($owner: String!, $repo: String!, $after: String) {
  repository(owner: $owner, name: $repo) {
    name url isPrivate owner { login }
    pullRequests(states: OPEN, first: 40, after: $after, orderBy: { field: UPDATED_AT, direction: DESC }) {
      totalCount
      pageInfo { hasNextPage endCursor }
      nodes {
        number title url isDraft createdAt updatedAt mergeable authorAssociation
        additions deletions changedFiles totalCommentsCount
        author { __typename login }
        reviews(last: 20) { nodes { state submittedAt authorAssociation author { __typename login } } }
        commits(last: 1) { nodes { commit { committedDate statusCheckRollup { state } } } }
        ${LABELS}
      }
    }
    allIssues: issues(states: OPEN) { totalCount }
  }
}`;

type Raw = Record<string, any>;
const nodes = (value: unknown): Raw[] => (((value as Raw | null)?.nodes ?? []) as (Raw | null)[]).filter((n) => n !== null);
const time = (value: unknown): number => (typeof value === "string" ? Date.parse(value) || 0 : 0);
const isBot = (author: Raw | null): boolean => author?.__typename === "Bot";
const TEAM = ["OWNER", "MEMBER", "COLLABORATOR"];

const labels = (item: Raw): Label[] => nodes(item.labels).map((l) => ({ name: String(l.name), color: String(l.color) }));
const base = (item: Raw) => ({ number: Number(item.number), title: String(item.title), url: String(item.url), author: String(item.author?.login ?? "ghost") });

/** Whose turn it is. Only reviews by the project's own people count, not those of bots, visitors or the author. */
function stageOf(pr: Raw): Pick<BoardPull, "stage" | "why" | "since"> {
  const commit = nodes(pr.commits)[0]?.commit as Raw | undefined;
  const pushed = Math.max(time(pr.createdAt), time(commit?.committedDate));
  const reviews = nodes(pr.reviews)
    .filter((r) => TEAM.includes(r.authorAssociation) && !isBot(r.author) && r.author?.login !== pr.author?.login && r.submittedAt)
    .sort((a, b) => time(a.submittedAt) - time(b.submittedAt));
  const reviewed = time(reviews.at(-1)?.submittedAt);
  const at = (stage: Stage, why: string, when = pushed) => ({ stage, why, since: new Date(when).toISOString() });

  if (pr.isDraft) return at("draft", "Not finished yet");
  if (pr.mergeable === "CONFLICTING") return at("author", "Has a merge conflict");
  const checks = commit?.statusCheckRollup?.state;
  if (checks === "FAILURE" || checks === "ERROR") return at("author", "Checks are failing");

  // Each person's last verdict stands. A plain comment afterwards doesn't withdraw it.
  const verdicts = new Map<string, Raw>();
  for (const r of reviews) if (["APPROVED", "CHANGES_REQUESTED", "DISMISSED"].includes(r.state)) verdicts.set(r.author?.login ?? "", r);
  const standing = [...verdicts.values()];
  const asks = standing.filter((r) => r.state === "CHANGES_REQUESTED");
  if (asks.length > 0) {
    const asked = Math.max(...asks.map((r) => time(r.submittedAt)));
    return pushed > asked ? at("review", "New commits since changes were requested") : at("author", "Changes were requested", asked);
  }
  const approved = Math.max(0, ...standing.filter((r) => r.state === "APPROVED").map((r) => time(r.submittedAt)));
  if (approved > 0) {
    if (pushed > approved) return at("review", "New commits since it was approved");
    return at("merge", checks === "PENDING" || checks === "EXPECTED" ? "Approved, checks still running" : "Approved", approved);
  }
  if (reviewed === 0) return at("review", "No review yet");
  return pushed > reviewed ? at("review", "New commits since the last review") : at("author", "Has review comments to answer", reviewed);
}

function toPull(pr: Raw): BoardPull {
  return {
    ...base(pr),
    isBot: isBot(pr.author),
    firstTime: pr.authorAssociation === "FIRST_TIME_CONTRIBUTOR" || pr.authorAssociation === "FIRST_TIMER",
    ...stageOf(pr),
    updatedAt: String(pr.updatedAt),
    additions: Number(pr.additions),
    deletions: Number(pr.deletions),
    files: Number(pr.changedFiles),
    comments: Number(pr.totalCommentsCount ?? 0),
    labels: labels(pr),
  };
}

const toIssue = (issue: Raw): BoardIssue => ({
  ...base(issue),
  createdAt: String(issue.createdAt),
  comments: Number(issue.comments?.totalCount ?? 0),
  assigned: Number(issue.assignees?.totalCount ?? 0) > 0,
  hasPull: Number(issue.closedByPullRequestsReferences?.totalCount ?? 0) > 0,
  labels: labels(issue),
});

const nextOf = (list: Raw | null | undefined): string | null => (list?.pageInfo?.hasNextPage ? String(list.pageInfo.endCursor) : null);

/** From ISSUES_QUERY's `repository`. */
export function toIssuePage(repository: Raw): IssuePage {
  const next = nextOf(repository.issues);
  return { isPrivate: repository.isPrivate !== false, total: Number(repository.issues.totalCount), issues: nodes(repository.issues).map(toIssue), ...(next ? { next } : {}) };
}

/** From BOARD_QUERY's `repository`, and the first issues when they were asked for. */
export function toBoard(repository: Raw, first: IssuePage | null): Board {
  const { pullRequests } = repository;
  const next = nextOf(pullRequests);
  return {
    // As GitHub writes them, whatever the user typed.
    owner: String(repository.owner.login),
    repo: String(repository.name),
    url: String(repository.url),
    isPrivate: repository.isPrivate !== false,
    totalPulls: Number(pullRequests.totalCount),
    totalIssues: Number(repository.allIssues.totalCount),
    pulls: nodes(pullRequests).map(toPull),
    issues: first?.issues ?? [],
    ...(next ? { next } : {}),
    ...(first?.next ? { nextIssues: first.next } : {}),
  };
}

/** The counts of several projects in one query. Names go in as variables. */
export function countsQuery(many: number): string {
  const each = Array.from({ length: many }, (_, i) => i);
  return `query(${each.map((i) => `$o${i}: String!, $r${i}: String!`).join(", ")}) {
${each.map((i) => `  p${i}: repository(owner: $o${i}, name: $r${i}) { name owner { login } pullRequests(states: OPEN) { totalCount } issues(states: OPEN) { totalCount } }`).join("\n")}
}`;
}

export const toCounts = (r: Raw): ProjectCounts => ({
  owner: String(r.owner.login),
  repo: String(r.name),
  openPulls: Number(r.pullRequests.totalCount),
  openIssues: Number(r.issues.totalCount),
});
