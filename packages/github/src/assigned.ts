// The open issues that are assigned to someone, in any public project, and the pull requests that are about them.
import type { Label } from "./board.ts";
import { type Mention, toMentions } from "./mentions.ts";

export interface AssignedPull {
  number: number;
  url: string;
  author: string;
}

export interface AssignedIssue {
  owner: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  labels: Label[];
  /** Open pull requests that say they close it. */
  closing: AssignedPull[];
  /** Open pull requests of the same project that only mention it. */
  mentioning: AssignedPull[];
}

export interface AssignedIssues {
  /** Newest activity first. */
  issues: AssignedIssue[];
  /** Whether GitHub has more than these. */
  more: boolean;
}

export const ASSIGNED_QUERY = `query($search: String!) {
  search(query: $search, type: ISSUE, first: 30) {
    issueCount
    nodes {
      ... on Issue {
        number title url createdAt updatedAt
        repository { name isPrivate owner { login } }
        labels(first: 6) { nodes { name color } }
        closedByPullRequestsReferences(first: 5, includeClosedPrs: false) { nodes { number url state author { login } } }
        timelineItems(last: 10, itemTypes: [CROSS_REFERENCED_EVENT]) {
          nodes { ... on CrossReferencedEvent { source { ... on PullRequest { number url state author { login } repository { name owner { login } } } } } }
        }
      }
    }
  }
}`;

type Raw = Record<string, any>;
const nodes = (value: unknown): Raw[] => (((value as Raw | null)?.nodes ?? []) as (Raw | null)[]).filter((n) => n !== null);
const openOnes = (pulls: Raw[]): AssignedPull[] =>
  pulls.filter((p) => p.state === "OPEN").map((p) => ({ number: Number(p.number), url: String(p.url), author: String(p.author?.login ?? "ghost") }));

/** From ASSIGNED_QUERY's `search`. Private projects are left out, whatever the search found. */
export function toAssigned(search: Raw): AssignedIssues {
  const found = nodes(search).filter((i) => typeof i.number === "number");
  return {
    more: Number(search.issueCount ?? 0) > found.length,
    issues: found
      .filter((i) => i.repository?.isPrivate === false)
      .map((i) => {
        const [owner, repo] = [String(i.repository.owner.login), String(i.repository.name)];
        const sources = nodes(i.timelineItems).flatMap((event): Raw[] => (event.source?.repository?.name === repo && event.source.repository.owner.login === owner ? [event.source] : []));
        return {
          owner, repo,
          number: Number(i.number), title: String(i.title), url: String(i.url), createdAt: String(i.createdAt), updatedAt: String(i.updatedAt),
          labels: nodes(i.labels).map((l) => ({ name: String(l.name), color: String(l.color) })),
          closing: openOnes(nodes(i.closedByPullRequestsReferences)),
          mentioning: openOnes(sources),
        };
      }),
  };
}

/** A ticket that is kept elsewhere, and the project on GitHub it belongs to. */
export interface TicketOf {
  owner: string;
  repo: string;
  key: string;
}

/** Looks for the open pull requests of several tickets in one request. */
export const manyMentionsQuery = (many: number): string => {
  const each = Array.from({ length: many }, (_, i) => i);
  return `query(${each.map((i) => `$s${i}: String!`).join(", ")}) {
${each.map((i) => `  t${i}: search(query: $s${i}, type: ISSUE, first: 5) { nodes { ... on PullRequest { number url title body author { login } } } }`).join("\n")}
}`;
};

export const mentionSearch = ({ owner, repo, key }: TicketOf): string => {
  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) throw new Error("not a ticket key");
  return `repo:${owner}/${repo} is:pr is:open "${key}"`;
};

/** One list for each ticket, in the same order. */
export const toManyMentions = (data: Raw, tickets: readonly TicketOf[]): Mention[][] => tickets.map(({ key }, i) => toMentions(data[`t${i}`] ?? {}, key));
