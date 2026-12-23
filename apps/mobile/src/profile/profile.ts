// A person on GitHub, as docs/API.md describes it, and what the screens say about them.

export interface ProfileRepo {
  owner: string;
  repo: string;
  description?: string;
  language?: string;
  /** Six hex digits, without "#". */
  color?: string;
  stars: number;
  forks: number;
  isFork: boolean;
}

export interface Contributions {
  /** The first day, such as 2026-01-31. */
  from: string;
  /** One for each day up to today. */
  counts: number[];
  /** GitHub's shade for each day, "0" to "4". */
  levels: string;
  /** Public work only, like `reviews`. */
  total: number;
  reviews: number;
  /** `counts` also has private work, as a number only. */
  hasPrivate: boolean;
}

export interface MergedProject {
  owner: string;
  repo: string;
  merged: number;
  stars: number;
}

export interface PullWork {
  opened: number;
  merged: number;
  /** Merged in projects of others. */
  elsewhere: number;
  /** The first few of `projectCount`. */
  projects: MergedProject[];
  projectCount: number;
  /** The projects were counted from this many, the newest. */
  counted: number;
}

/** What is missing is empty on GitHub, or could not be read. */
export interface Profile {
  login: string;
  isYou: boolean;
  name?: string;
  bio?: string;
  company?: string;
  location?: string;
  website?: string;
  since?: string;
  followers?: number;
  following?: number;
  starred?: number;
  repositories?: number;
  pinnedByStars: boolean;
  pinned: ProfileRepo[];
  recent: ProfileRepo[];
  organizations?: string[];
  contributions?: Contributions;
  pulls?: PullWork;
}

// ---- Reading one, from the server or from the phone

type Raw = Record<string, unknown>;
const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null;
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;
const listOf = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRaw) : []);

/** Only the named fields, and of those only the ones of the right kind. */
function some<K extends string, T>(from: Raw, keys: readonly K[], fits: (value: unknown) => value is T): { [P in K]?: T } {
  return Object.fromEntries(keys.filter((key) => fits(from[key])).map((key) => [key, from[key]])) as { [P in K]?: T };
}
const isWords = (value: unknown): value is string => typeof value === "string" && value !== "";

const readRepos = (value: unknown): ProfileRepo[] =>
  listOf(value).flatMap((r) =>
    isWords(r.owner) && isWords(r.repo)
      ? [{ owner: r.owner, repo: r.repo, stars: 0, forks: 0, isFork: r.isFork === true, ...some(r, ["description", "language", "color"], isWords), ...some(r, ["stars", "forks"], isCount) }]
      : [],
  );

function readContributions(value: unknown): Contributions | undefined {
  if (!isRaw(value) || !Array.isArray(value.counts) || !value.counts.every(isCount) || value.counts.length === 0) return undefined;
  const { from, counts, levels, total, reviews } = value;
  if (typeof from !== "string" || Number.isNaN(dayOf(from, 0).getTime()) || typeof levels !== "string" || levels.length !== counts.length || !isCount(total) || !isCount(reviews)) return undefined;
  return { from, counts: counts as number[], levels, total, reviews, hasPrivate: value.hasPrivate === true };
}

function readPulls(value: unknown): PullWork | undefined {
  if (!isRaw(value)) return undefined;
  const { opened, merged, elsewhere, projectCount, counted } = value;
  if (![opened, merged, elsewhere, projectCount, counted].every(isCount)) return undefined;
  const projects = listOf(value.projects).flatMap((p) => (isWords(p.owner) && isWords(p.repo) && isCount(p.merged) ? [{ owner: p.owner, repo: p.repo, merged: p.merged, stars: isCount(p.stars) ? p.stars : 0 }] : []));
  return { opened, merged, elsewhere, projectCount, counted, projects } as PullWork;
}

/** Null for anything that is no profile, such as the answer of an older backend. */
export function readProfile(value: unknown): Profile | null {
  if (!isRaw(value) || !isWords(value.login) || !Array.isArray(value.pinned)) return null;
  const [contributions, pulls] = [readContributions(value.contributions), readPulls(value.pulls)];
  return {
    login: value.login, isYou: value.isYou === true, pinnedByStars: value.pinnedByStars === true, pinned: readRepos(value.pinned), recent: readRepos(value.recent),
    ...some(value, ["name", "bio", "company", "location", "website", "since"], isWords),
    ...some(value, ["followers", "following", "starred", "repositories"], isCount),
    ...(Array.isArray(value.organizations) ? { organizations: value.organizations.filter(isWords) } : {}),
    ...(contributions ? { contributions } : {}),
    ...(pulls ? { pulls } : {}),
  };
}

// ---- Days

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** In UTC throughout: the days are GitHub's, whatever the phone's own time. */
const dayOf = (from: string, index: number): Date => new Date(Date.parse(`${from}T00:00:00Z`) + index * 86_400_000);

/** "5 Jan" */
export function dayName(from: string, index: number): string {
  const day = dayOf(from, index);
  return `${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}`;
}

/** How many squares the first column leaves free, because weeks start on Sunday. */
export const offsetOf = (from: string): number => dayOf(from, 0).getUTCDay();

/** Where each month starts, by column. One right at the edge is left out when the next would run into it. */
export function monthsOf({ from, counts }: Pick<Contributions, "from" | "counts">): { week: number; label: string }[] {
  const offset = offsetOf(from);
  const found: { week: number; label: string }[] = [];
  for (let i = 0; i < counts.length; i++) {
    const day = dayOf(from, i);
    if (i === 0 || day.getUTCDate() === 1) found.push({ week: Math.floor((i + offset) / 7), label: MONTHS[day.getUTCMonth()] });
  }
  return found.filter(({ week }, i) => i !== 0 || !found[1] || found[1].week - week >= 3);
}

export interface Streaks {
  /** Up to today, or up to yesterday while today is still empty. */
  current: number;
  longest: number;
  /** Days with at least one contribution. */
  active: number;
}

export function streaksOf(counts: readonly number[]): Streaks {
  let [run, longest, before] = [0, 0, 0];
  for (const count of counts) {
    before = run;
    run = count > 0 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return { current: run || before, longest, active: counts.filter((c) => c > 0).length };
}

// ---- Words

/** 1407 is "1,407". */
export const withCommas = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ",");

/** 25865 is "25.9k". */
export function short(n: number): string {
  if (n < 1_000) return String(n);
  const [size, unit] = n < 999_500 ? [n / 1_000, "k"] : [n / 1_000_000, "M"];
  return `${size < 99.95 ? size.toFixed(1).replace(/\.0$/, "") : Math.round(size)}${unit}`;
}

export const many = (n: number, one: string, more = `${one}s`): string => `${withCommas(n)} ${n === 1 ? one : more}`;

/** The whole graph in a few sentences, for a screen reader. */
export function spokenYear(contributions: Contributions): string {
  const { counts, total, from } = contributions;
  const { current, longest, active } = streaksOf(counts);
  if (active === 0) return "No contributions in the last year.";
  const best = counts.indexOf(Math.max(...counts));
  return [
    `${many(total, "public contribution")} in the last year, on ${many(active, "day")}.`,
    `Current streak: ${many(current, "day")}. Longest streak: ${many(longest, "day")}.`,
    `The busiest day was ${dayName(from, best)}, with ${withCommas(counts[best])}.`,
  ].join(" ");
}

/** A name that can only belong to a person: bots have brackets in theirs, teams can have spaces. */
export const isPerson = (login: string): boolean => /^[a-z\d][a-z\d_-]{0,38}$/i.test(login) && login.toLowerCase() !== "ghost";

const GITHUB = "https://github.com";
export const personUrl = (login: string, tab = ""): string => `${GITHUB}/${encodeURIComponent(login)}${tab && `?tab=${tab}`}`;
export const repoUrl = ({ owner, repo }: Pick<ProfileRepo, "owner" | "repo">): string => `${GITHUB}/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
export const mergedUrl = (project: Pick<ProfileRepo, "owner" | "repo">, login: string): string =>
  `${repoUrl(project)}/pulls?q=${encodeURIComponent(`is:pr is:merged author:${login}`)}`;

/** What the user shares about themselves. */
export function shareText({ login, name, contributions, pulls }: Profile): string {
  const facts = [
    contributions && contributions.total > 0 && many(contributions.total, "public contribution"),
    pulls && pulls.merged > 0 && `${many(pulls.merged, "pull request")} merged`,
    contributions && contributions.reviews > 0 && `${many(contributions.reviews, "review")} given`,
  ].filter((fact) => typeof fact === "string");
  const names = (pulls?.projects ?? []).slice(0, 3).map((p) => `${p.owner}/${p.repo}`);
  return [
    name && name !== login ? `${name} (@${login}) on GitHub` : `@${login} on GitHub`,
    ...(facts.length > 0 ? [`In the last year: ${facts.join(", ")}.`] : []),
    ...(names.length > 0 ? [`Merged into ${names.join(", ")}${pulls!.projectCount > names.length ? " and others" : ""}.`] : []),
    personUrl(login),
  ].join("\n");
}
