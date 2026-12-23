// What was merged into a project since its latest release. GitHub can't filter a project's
// pull requests by when they were merged, only its search can.

export interface Release {
  tag: string;
  url: string;
  publishedAt: string;
  /** The commit it was made from. */
  commit?: { sha: string; date: string };
}

export interface ReleaseBase {
  owner: string;
  repo: string;
  isPrivate: boolean;
  /** Missing for a project without any code. */
  branch?: string;
  /** Neither a draft nor a pre-release. */
  release?: Release;
}

export interface MergedPull {
  number: number;
  title: string;
  url: string;
  author: string;
  isBot: boolean;
  mergedAt: string;
  /** The commit it became. */
  sha?: string;
  labels: string[];
}

export interface MergedPulls {
  /** How many there are. `pulls` has at most 100 of them. */
  total: number;
  pulls: MergedPull[];
}

export const RELEASE_QUERY = `query($owner: String!, $repo: String!) {
  repository(owner: $owner, name: $repo) {
    name isPrivate owner { login } defaultBranchRef { name }
    latestRelease { tagName url publishedAt tagCommit { oid committedDate } }
  }
}`;

export const MERGED_QUERY = `query($search: String!) {
  search(type: ISSUE, query: $search, first: 100) {
    issueCount
    nodes {
      ... on PullRequest {
        number title url mergedAt mergeCommit { oid } author { __typename login } labels(first: 10) { nodes { name } }
      }
    }
  }
}`;

/** Branch names can have a quote in them, which would end the name here. GitHub reads a question mark as nothing. */
export const mergedSearch = (owner: string, repo: string, branch: string, since: string): string =>
  `repo:${owner}/${repo} is:pr is:merged base:"${branch.replace(/["\\]/g, "?")}" merged:>=${since} sort:created-desc`;

type Raw = Record<string, any>;

/** From RELEASE_QUERY's `repository`. */
export function toReleaseBase(r: Raw): ReleaseBase {
  const { latestRelease: latest, defaultBranchRef: branch } = r;
  return {
    owner: String(r.owner.login),
    repo: String(r.name),
    isPrivate: r.isPrivate !== false,
    ...(branch ? { branch: String(branch.name) } : {}),
    ...(latest?.publishedAt
      ? {
          release: {
            tag: String(latest.tagName),
            url: String(latest.url),
            publishedAt: String(latest.publishedAt),
            ...(latest.tagCommit ? { commit: { sha: String(latest.tagCommit.oid), date: String(latest.tagCommit.committedDate) } } : {}),
          },
        }
      : {}),
  };
}

/** From MERGED_QUERY's answer. */
export function toMergedPulls({ search }: Raw): MergedPulls {
  return {
    total: Number(search.issueCount),
    pulls: ((search.nodes ?? []) as (Raw | null)[])
      .filter((p): p is Raw => typeof p?.number === "number")
      .map((p) => ({
        number: p.number,
        title: String(p.title),
        url: String(p.url),
        author: String(p.author?.login ?? "ghost"),
        isBot: p.author?.__typename === "Bot",
        mergedAt: String(p.mergedAt),
        ...(p.mergeCommit ? { sha: String(p.mergeCommit.oid) } : {}),
        labels: ((p.labels?.nodes ?? []) as (Raw | null)[]).flatMap((l) => (l ? [String(l.name)] : [])),
      })),
  };
}
