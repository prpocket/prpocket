// Finding the open pull requests for a ticket that is kept somewhere other than GitHub.

export const MENTIONS_QUERY = `query($search: String!) {
  search(query: $search, type: ISSUE, first: 20) { nodes { ... on PullRequest { number url title body author { login } } } }
}`;

export interface Mention {
  number: number;
  url: string;
  author: string;
  /** Not only somewhere in the description. */
  inTitle: boolean;
}

type Raw = Record<string, any>;

/** GitHub's search is loose, so each result is looked at again. Those that name it in the title come first. */
export function toMentions(search: Raw, key: string): Mention[] {
  const names = new RegExp(`(?<![\\w-])${key}(?![\\w-])`, "i");
  return ((search.nodes ?? []) as (Raw | null)[])
    .filter((pr): pr is Raw => typeof pr?.number === "number")
    .map((pr) => ({ pr, inTitle: names.test(String(pr.title)) }))
    .filter(({ pr, inTitle }) => inTitle || names.test(String(pr.body)))
    .map(({ pr, inTitle }) => ({ number: pr.number, url: String(pr.url), author: String(pr.author?.login ?? "ghost"), inTitle }))
    .sort((a, b) => Number(b.inTitle) - Number(a.inTitle));
}
