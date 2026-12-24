// Issues of the same project whose titles are about the same thing. Only words are compared.

/** GitHub allows five of OR, AND and NOT in one search. */
const MOST_WORDS = 5;
const MOST_FOUND = 3;

/** Words that say little about what an issue is about. */
const FILLER = new Set(
  ("about add after all also and any are been before being bug but can cannot could does doesn don during each error even feature fix for from get gets getting " +
    "has have how into isn issue its just like make more need needs not now only please problem report request should some something still support than that the their then " +
    "there they this too use used using very want was way were what when where which while will with without won work working works would you your").split(" "),
);

export interface SimilarIssue {
  number: number;
  title: string;
  url: string;
  /** "done" was closed as solved, "closed" for any other reason. */
  state: "open" | "done" | "closed";
  /** When it was closed, or opened if it is still open. */
  at: string;
}

const split = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];

/** "crash" and "crashes" are the same word here. */
const stem = (word: string): string => /^(.{4,}?)(?:e|es|s|ed|ing)$/u.exec(word)?.[1] ?? word;

/** The words of a title that tell it from others, the longest ones if there are many. `project` holds names that every issue there may mention. */
export function tellingWords(title: string, project: readonly string[] = []): string[] {
  const names = new Set(project.flatMap(split));
  const seen = new Set<string>();
  const words = split(title.replace(/```[^]*?(```|$)/g, " ")).filter((word) => {
    if (word.length < 3 || word.length > 40 || /^\d+$/.test(word) || FILLER.has(word) || names.has(word) || seen.has(stem(word))) return false;
    seen.add(stem(word));
    return true;
  });
  const kept = new Set([...words].sort((a, b) => b.length - a.length).slice(0, MOST_WORDS));
  return words.filter((word) => kept.has(word));
}

/** Words hold only letters and digits, so none can end its quotes. The brackets keep every word inside the project. */
export const similarSearch = (owner: string, repo: string, words: readonly string[]): string =>
  `repo:${owner}/${repo} is:issue in:title (${words.map((word) => `"${word}"`).join(" OR ")})`;

export const SIMILAR_QUERY = `query($search: String!) {
  search(query: $search, type: ISSUE_ADVANCED, first: 50) {
    nodes { ... on Issue { number title url state stateReason createdAt closedAt repository { nameWithOwner isPrivate } } }
  }
}`;

type Raw = Record<string, any>;

/** Those that share at least three of the words, or both if there are only two. The most alike first, then the newest. */
export function toSimilar(search: Raw, { owner, repo, number }: { owner: string; repo: string; number: number }, words: readonly string[]): SimilarIssue[] {
  const name = `${owner}/${repo}`.toLowerCase();
  const wanted = words.map(stem);
  return ((search.nodes ?? []) as (Raw | null)[])
    .filter((issue): issue is Raw => typeof issue?.number === "number" && issue.number !== number && !issue.repository?.isPrivate && String(issue.repository?.nameWithOwner).toLowerCase() === name)
    .map((issue) => {
      const has = new Set(split(String(issue.title)).map(stem));
      return { issue, shared: wanted.filter((word) => has.has(word)).length };
    })
    .filter(({ shared }) => shared >= Math.min(3, wanted.length))
    .sort((a, b) => b.shared - a.shared || b.issue.number - a.issue.number)
    .slice(0, MOST_FOUND)
    .map(({ issue }) => ({
      number: issue.number,
      title: String(issue.title),
      url: String(issue.url),
      state: issue.state === "OPEN" ? "open" : issue.stateReason === "COMPLETED" ? "done" : "closed",
      at: String(issue.closedAt ?? issue.createdAt),
    }));
}
