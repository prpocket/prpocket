// A project's labels, and which of them one issue or pull request has.
export interface Label {
  name: string;
  color: string;
  description?: string;
}

export interface LabelChoice {
  isPrivate: boolean;
  /** Whether the user is on the project's team. */
  canTriage: boolean;
  /** Everything there is to choose from, by name. */
  all: Label[];
  /** Names of those it has now. */
  on: string[];
}

export const LABELS_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    isPrivate viewerPermission
    labels(first: 100, after: $after, orderBy: { field: NAME, direction: ASC }) { nodes { name color description } pageInfo { hasNextPage endCursor } }
    issueOrPullRequest(number: $number) {
      ... on Issue { labels(first: 100) { nodes { name } } }
      ... on PullRequest { labels(first: 100) { nodes { name } } }
    }
  }
}`;

type Raw = Record<string, any>;
const nodes = (value: unknown): Raw[] => (((value as Raw | null)?.nodes ?? []) as (Raw | null)[]).filter((n) => n !== null);

/** GitHub lets these label, close and assign. */
export const canTriage = (permission: unknown): boolean => ["TRIAGE", "WRITE", "MAINTAIN", "ADMIN"].includes(String(permission));

/** One page of LABELS_QUERY's `repository`. Null when nothing has this number. */
export function toLabelChoice(repository: Raw): { choice: LabelChoice; next: string | null } | null {
  const item = repository.issueOrPullRequest;
  if (!item) return null;
  const page = repository.labels?.pageInfo;
  return {
    choice: {
      isPrivate: repository.isPrivate !== false,
      canTriage: canTriage(repository.viewerPermission),
      all: nodes(repository.labels).map((l) => ({ name: String(l.name), color: String(l.color), ...(l.description ? { description: String(l.description) } : {}) })),
      on: nodes(item.labels).map((l) => String(l.name)),
    },
    next: page?.hasNextPage ? String(page.endCursor) : null,
  };
}
