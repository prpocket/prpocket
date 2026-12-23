// What a person shows on GitHub: who they are, what they did in the last year, and where.
// Only what everyone may see. What GitHub adds for the signed-in user, such as private work, is taken out here.

export interface ProfileRepo {
  owner: string;
  repo: string;
  description?: string;
  language?: string;
  /** The language's colour: six hex digits, without "#". */
  color?: string;
  stars: number;
  forks: number;
  isFork: boolean;
}

/** A part that is missing is empty, or GitHub doesn't give it to this app. */
export interface ProfilePerson {
  login: string;
  name?: string;
  bio?: string;
  company?: string;
  location?: string;
  /** A web address. */
  website?: string;
  since?: string;
  followers?: number;
  following?: number;
  starred?: number;
  repositories?: number;
  pinned: ProfileRepo[];
  /** Their own, most stars first. */
  popular: ProfileRepo[];
  /** Pushed to last. */
  recent: ProfileRepo[];
}

export interface Contributions {
  /** The first day, such as 2026-01-31. */
  from: string;
  /** One number for each day from then on, up to today. */
  counts: number[];
  /** GitHub's shade for each day, as one digit from 0 to 4. */
  levels: string;
  /** Without private work. */
  total: number;
  reviews: number;
  /**
   * `counts` also holds private work, as a number only: that of people who chose to show it on GitHub, or that the
   * signed-in user may see anyway. GitHub gives only its sum, so it can't be taken out by the day.
   */
  hasPrivate: boolean;
}

/** Pull requests of the last year. */
export interface PullWork {
  opened: number;
  merged: number;
  /** Merged in projects of others. */
  elsewhere: number;
  /** Those projects, most merged first. */
  projects: MergedProject[];
  /** How many of `elsewhere` the projects were counted from: the newest ones. */
  counted: number;
}

export interface MergedProject {
  owner: string;
  repo: string;
  merged: number;
  stars: number;
}

// ---- Who they are

const REPO = "name owner { login } description isPrivate isFork stargazerCount forkCount primaryLanguage { name color }";

/** Asked for by name, so that one GitHub refuses can be left out. */
export const PERSON_PARTS: Readonly<Record<string, string>> = {
  name: "name",
  bio: "bio",
  company: "company",
  location: "location",
  websiteUrl: "websiteUrl",
  createdAt: "createdAt",
  followers: "followers { totalCount }",
  following: "following { totalCount }",
  starredRepositories: "starredRepositories { totalCount }",
  pinnedItems: `pinnedItems(first: 6, types: REPOSITORY) { nodes { ... on Repository { ${REPO} } } }`,
  popular: `popular: repositories(first: 6, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false, orderBy: { field: STARGAZERS, direction: DESC }) { nodes { ${REPO} } }`,
  recent: `recent: repositories(first: 6, ownerAffiliations: OWNER, privacy: PUBLIC, orderBy: { field: PUSHED_AT, direction: DESC }) { totalCount nodes { ${REPO} } }`,
};

export const personQuery = (parts: Iterable<string>): string =>
  `query($login: String!) { user(login: $login) { login ${[...parts].map((part) => PERSON_PARTS[part]).join(" ")} } }`;

type Raw = Record<string, any>;

const words = (value: unknown): string | undefined => (typeof value === "string" && value.trim() ? value.trim() : undefined);
const count = (list: Raw | null | undefined): number | undefined => (typeof list?.totalCount === "number" ? list.totalCount : undefined);

/** People often leave out the "https://". Anything that isn't a web address is dropped. */
function website(value: unknown): string | undefined {
  const text = words(value);
  if (!text) return undefined;
  const address = /^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`;
  return /^https?:\/\/[^\s/@]+\.[^\s/@]+(?:[/?#]\S*)?$/i.test(address) ? address : undefined;
}

function repos(list: Raw | null | undefined): ProfileRepo[] {
  return ((list?.nodes ?? []) as (Raw | null)[]).flatMap((r) => {
    // Unless GitHub says it is public, it isn't shown.
    if (r?.isPrivate !== false || typeof r.owner?.login !== "string" || typeof r.name !== "string") return [];
    const color = /^#([\da-f]{6})$/i.exec(String(r.primaryLanguage?.color))?.[1];
    return [{
      owner: r.owner.login, repo: r.name, stars: Number(r.stargazerCount ?? 0), forks: Number(r.forkCount ?? 0), isFork: r.isFork === true,
      ...set("description", words(r.description)), ...set("language", words(r.primaryLanguage?.name)), ...set("color", color),
    }];
  });
}

const set = <K extends string, V>(key: K, value: V | undefined): { [P in K]?: V } => (value === undefined ? {} : ({ [key]: value } as { [P in K]?: V }));

export function toPerson(user: Raw): ProfilePerson {
  return {
    login: String(user.login),
    ...set("name", words(user.name)), ...set("bio", words(user.bio)), ...set("company", words(user.company)), ...set("location", words(user.location)),
    ...set("website", website(user.websiteUrl)), ...set("since", words(user.createdAt)),
    ...set("followers", count(user.followers)), ...set("following", count(user.following)),
    ...set("starred", count(user.starredRepositories)), ...set("repositories", count(user.recent)),
    pinned: repos(user.pinnedItems), popular: repos(user.popular), recent: repos(user.recent),
  };
}

// ---- What they did

const BY_PROJECT = "(maxRepositories: 100) { repository { isPrivate } contributions { totalCount } }";

/** The last year, as GitHub counts it. */
export const CONTRIBUTIONS_QUERY = `query($login: String!) { user(login: $login) { contributionsCollection {
  restrictedContributionsCount totalPullRequestReviewContributions
  contributionCalendar { totalContributions weeks { contributionDays { date contributionCount contributionLevel } } }
  commits: commitContributionsByRepository${BY_PROJECT}
  issues: issueContributionsByRepository${BY_PROJECT}
  pulls: pullRequestContributionsByRepository${BY_PROJECT}
  reviews: pullRequestReviewContributionsByRepository${BY_PROJECT}
} } }`;

const LEVELS = ["NONE", "FIRST_QUARTILE", "SECOND_QUARTILE", "THIRD_QUARTILE", "FOURTH_QUARTILE"];

/** Null when GitHub gives no calendar. */
export function toContributions(user: Raw): Contributions | null {
  const all = user.contributionsCollection as Raw | null | undefined;
  const days = ((all?.contributionCalendar?.weeks ?? []) as Raw[]).flatMap((week) => (week.contributionDays ?? []) as Raw[]);
  if (!all || days.length === 0) return null;
  // Work in private projects that the signed-in user may see too. The rest is in GitHub's own count.
  const unseen = (list: unknown): number =>
    ((list ?? []) as Raw[]).filter((r) => r.repository?.isPrivate !== false).reduce((sum, r) => sum + Number(r.contributions?.totalCount ?? 0), 0);
  const reviews = unseen(all.reviews);
  const hidden = Number(all.restrictedContributionsCount ?? 0) + unseen(all.commits) + unseen(all.issues) + unseen(all.pulls) + reviews;
  return {
    from: String(days[0].date),
    counts: days.map((d) => Number(d.contributionCount)),
    levels: days.map((d) => Math.max(0, LEVELS.indexOf(d.contributionLevel))).join(""),
    total: Math.max(0, Number(all.contributionCalendar.totalContributions) - hidden),
    reviews: Math.max(0, Number(all.totalPullRequestReviewContributions ?? 0) - reviews),
    hasPrivate: hidden > 0,
  };
}

// ---- Where their pull requests were merged

export const PULL_WORK_QUERY = `query($opened: String!, $merged: String!, $elsewhere: String!, $after: String) {
  opened: search(type: ISSUE, query: $opened) { issueCount }
  merged: search(type: ISSUE, query: $merged) { issueCount }
  elsewhere: search(type: ISSUE, query: $elsewhere, first: 100, after: $after) {
    issueCount pageInfo { hasNextPage endCursor }
    nodes { ... on PullRequest { repository { name owner { login } isPrivate stargazerCount } } }
  }
}`;

/** `login` must be checked to be a GitHub name, as it becomes part of a search. `since` is a day. */
export const pullWorkSearches = (login: string, since: string) => ({
  opened: `is:pr is:public author:${login} created:>=${since}`,
  merged: `is:pr is:public is:merged author:${login} merged:>=${since}`,
  elsewhere: `is:pr is:public is:merged author:${login} -user:${login} merged:>=${since} sort:created-desc`,
});

/** From the pages of one search, newest pull requests first. */
export function toPullWork(pages: readonly Raw[]): PullWork {
  const projects = new Map<string, MergedProject>();
  let counted = 0;
  for (const node of pages.flatMap((page) => (page.elsewhere.nodes ?? []) as (Raw | null)[])) {
    const r = node?.repository as Raw | undefined;
    if (r?.isPrivate !== false) continue;
    counted++;
    const key = `${r.owner.login}/${r.name}`;
    const project = projects.get(key) ?? { owner: String(r.owner.login), repo: String(r.name), merged: 0, stars: Number(r.stargazerCount ?? 0) };
    projects.set(key, { ...project, merged: project.merged + 1 });
  }
  const [first] = pages;
  return {
    opened: Number(first.opened.issueCount), merged: Number(first.merged.issueCount), elsewhere: Number(first.elsewhere.issueCount), counted,
    projects: [...projects.values()].sort((a, b) => b.merged - a.merged || b.stars - a.stars),
  };
}
