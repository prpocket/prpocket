// A person's GitHub profile, with an eye on open source: what they did in the last year, and for whom.
// Read from GitHub each time and stored nowhere.
import { GitHubError, type GitHubRest } from "../../../packages/github/src/index.ts";
import type { MergedLately } from "../../../packages/github/src/merged.ts";
import type { Contributions, ProfilePerson, PullWork } from "../../../packages/github/src/profile.ts";
import { ApiError } from "./errors.ts";

export type ProfileGitHub = Pick<GitHubRest, "getPerson" | "getContributions" | "getPullWork" | "listPublicOrganizations">;
export interface ProfileDeps {
  github: () => Promise<ProfileGitHub>;
  now: () => number;
}

export interface ProfileView extends Omit<ProfilePerson, "popular"> {
  /** The user's own. */
  isYou: boolean;
  /** `pinned` holds those with the most stars, because nothing is pinned. */
  pinnedByStars: boolean;
  /** This and what follows is missing when GitHub didn't answer it. */
  organizations?: string[];
  contributions?: Contributions;
  /** `projects` has the first few, `projectCount` says how many there are. */
  pulls?: PullWork & { projectCount: number };
}

export const MAX_PROJECTS = 12;
/** As GitHub makes them. It becomes part of a search and an address, so nothing else gets through. */
const LOGIN = /^[a-z\d][a-z\d_-]{0,38}$/i;
const YEAR_MS = 365 * 24 * 3_600_000;

/** Whose profile a request is for: null for the user's own. Undefined when it is for something else. */
export function profileRoute(url: string): { login: string | null } | undefined {
  const { pathname } = new URL(url);
  if (/\/me\/profile$/.test(pathname)) return { login: null };
  const login = /\/me\/people\/([^/]*)$/.exec(pathname)?.[1];
  return login === undefined ? undefined : { login };
}

export const isMergedRoute = (url: string): boolean => /\/me\/merged$/.test(new URL(url).pathname);

const MONTH_MS = 30 * 24 * 3_600_000;

/** The user's own pull requests that public projects merged in the last 30 days. */
export async function getMerged(deps: { github: () => Promise<Pick<GitHubRest, "listMergedLately">>; now: () => number }, user: { login: string }): Promise<MergedLately> {
  if (!LOGIN.test(user.login)) throw new ApiError("invalid_request", "This is not a GitHub name.");
  return (await deps.github()).listMergedLately(user.login, new Date(deps.now() - MONTH_MS).toISOString().slice(0, 10));
}

/** A part the page can do without. */
async function optional<T>(part: Promise<T>): Promise<T | undefined> {
  try {
    return await part;
  } catch (error) {
    if (!(error instanceof GitHubError) || error.status === 401) throw error;
    console.error("part of a profile is missing:", error.message);
    return undefined;
  }
}

export async function getProfile(deps: ProfileDeps, user: { login: string }, login: string): Promise<ProfileView> {
  if (!LOGIN.test(login)) throw new ApiError("invalid_request", "This is not a GitHub name.");
  const github = await deps.github();
  const since = new Date(deps.now() - YEAR_MS).toISOString().slice(0, 10);
  const [person, contributions, pulls, organizations] = await Promise.all([
    github.getPerson(login),
    optional(github.getContributions(login)),
    optional(github.getPullWork(login, since)),
    optional(github.listPublicOrganizations(login)),
  ]);
  if (!person) throw new ApiError("not_found", `There is no person called ${login} on GitHub.`);
  const { popular, ...shown } = person;
  const pinnedByStars = person.pinned.length === 0;
  return {
    ...shown,
    isYou: person.login.toLowerCase() === user.login.toLowerCase(),
    pinnedByStars,
    pinned: pinnedByStars ? popular.filter((repo) => repo.stars > 0) : person.pinned,
    ...(organizations ? { organizations } : {}),
    ...(contributions ? { contributions } : {}),
    ...(pulls ? { pulls: { ...pulls, projects: pulls.projects.slice(0, MAX_PROJECTS), projectCount: pulls.projects.length } } : {}),
  };
}
