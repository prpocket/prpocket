// Someone's pull requests that were merged in public projects not long ago.

export interface MergedPull {
  owner: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  mergedAt: string;
}

export interface MergedLately {
  /** Newest first, at most 100. */
  pulls: MergedPull[];
  /** How many there are, also when that is more than these. */
  total: number;
}

export const MERGED_LATELY_QUERY = `query($search: String!) {
  search(query: $search, type: ISSUE, first: 100) {
    issueCount
    nodes { ... on PullRequest { number title url mergedAt repository { name isPrivate owner { login } } } }
  }
}`;

/** `since` is a day such as 2026-01-31. */
export function mergedLatelySearch(login: string, since: string): string {
  if (!/^[a-z\d][a-z\d_-]*$/i.test(login) || !/^\d{4}-\d\d-\d\d$/.test(since)) throw new Error("not a GitHub name and a day");
  return `is:pr is:merged is:public author:${login} merged:>=${since} sort:updated-desc`;
}

type Raw = Record<string, any>;

/** From MERGED_LATELY_QUERY's `search`. Private projects are left out, whatever the search found. */
export function toMergedLately(search: Raw): MergedLately {
  const found = ((search.nodes ?? []) as (Raw | null)[]).filter((p): p is Raw => typeof p?.mergedAt === "string");
  const shown = found.filter((p) => p.repository?.isPrivate === false);
  return {
    total: Math.max(Number(search.issueCount ?? 0) - (found.length - shown.length), shown.length),
    pulls: shown
      .map((p) => ({
        owner: String(p.repository.owner.login), repo: String(p.repository.name),
        number: Number(p.number), title: String(p.title), url: String(p.url), mergedAt: String(p.mergedAt),
      }))
      // GitHub can only sort by the last activity.
      .sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt)),
  };
}
