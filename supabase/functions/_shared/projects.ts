// Projects the user looks after: which ones, and everything open in each. What is open
// is read live from GitHub; only the names of the projects are stored.
import { GitHubError, type FoundPull, type GitHubRest } from "../../../packages/github/src/index.ts";
import type { Board, IssueFilter, IssuePage } from "../../../packages/github/src/board.ts";
import { ApiError } from "./errors.ts";
import type { Role, User } from "./inbox.ts";

export interface ProjectRef {
  owner: string;
  repo: string;
}

export interface ProjectView extends ProjectRef {
  /** Missing when GitHub could not say. */
  openPulls?: number;
  openIssues?: number;
}

export interface ProjectStore {
  /** In the order they were added. */
  list(userId: string): Promise<ProjectRef[]>;
  add(userId: string, project: ProjectRef): Promise<void>;
  remove(userId: string, project: ProjectRef): Promise<void>;
  /** Projects of the pull requests on the user's "To review" list. */
  reviewed(userId: string): Promise<ProjectRef[]>;
  /** Stores a pull request the user opens from a project, or finds the stored one. Answers its id. */
  visit(userId: string, role: Role, pull: FoundPull): Promise<string>;
}

export interface ProjectDeps {
  store: ProjectStore;
  github: () => Promise<Pick<GitHubRest, "getBoard" | "listIssues" | "countOpen" | "listOwnProjects" | "getPull">>;
}

export const MAX_PROJECTS = 20;
const MAX_SUGGESTIONS = 8;
const CURSOR = /^[\w+/=-]{1,300}$/;

const key = (p: ProjectRef): string => `${p.owner}/${p.repo}`.toLowerCase();
const isOwner = (s: string): boolean => /^[a-z\d][a-z\d-]{0,38}$/i.test(s);
const isRepo = (s: string): boolean => /^[\w.-]{1,100}$/.test(s) && !/^\.+$/.test(s);
const stops = (error: unknown): boolean => !(error instanceof GitHubError) || error.status === 401;

export function checked({ owner, repo }: ProjectRef): ProjectRef {
  if (!isOwner(owner) || !isRepo(repo)) throw new ApiError("invalid_request", "Write a project as owner/name, for example facebook/react.");
  return { owner, repo };
}

/** The user's projects with what is open in each, and a few they may want to add. */
export async function listProjects(deps: ProjectDeps, user: User): Promise<{ items: ProjectView[]; suggestions: ProjectRef[] }> {
  const mine = deps.store.list(user.id);
  // Both are extras: the list itself is still useful without them.
  const orNothing = <T>(what: string, read: Promise<T[]>): Promise<T[]> =>
    read.catch((error: unknown) => {
      if (stops(error)) throw error;
      console.error(`${what}:`, (error as Error).message);
      return [];
    });
  const [projects, reviewed, counts, own] = await Promise.all([
    mine,
    deps.store.reviewed(user.id),
    Promise.all([mine, deps.github()]).then(([list, github]) => orNothing("could not count what is open", github.countOpen(list))),
    deps.github().then((github) => orNothing("could not list the user's projects", github.listOwnProjects(user.login))),
  ]);
  const countOf = new Map(counts.map((c) => [key(c), c]));
  const known = new Set(projects.map(key));
  const suggestions = [...new Map([...reviewed, ...own].map((p) => [key(p), { owner: p.owner, repo: p.repo }])).values()];
  return {
    items: projects.map((p) => {
      const { openPulls, openIssues } = countOf.get(key(p)) ?? {};
      return { ...p, ...(openPulls === undefined ? {} : { openPulls, openIssues }) };
    }),
    suggestions: suggestions.filter((p) => !known.has(key(p))).slice(0, MAX_SUGGESTIONS),
  };
}

/** Everything open in a project, whoever opened it. Only for public ones, like the rest of PRPocket. */
export async function getBoard(deps: ProjectDeps, project: ProjectRef, after: string | null = null): Promise<Omit<Board, "isPrivate">> {
  const { owner, repo } = checked(project);
  if (after !== null && !CURSOR.test(after)) throw new ApiError("invalid_request", "after is not valid");
  const board = await (await deps.github()).getBoard(owner, repo, after);
  if (!board || board.isPrivate) throw new ApiError("not_found", `There is no public project called ${owner}/${repo} on GitHub.`);
  const { isPrivate: _, ...rest } = board;
  return rest;
}

/** More of a project's open issues, or only those that fit. */
export async function listIssues(deps: ProjectDeps, project: ProjectRef, after: string | null, filter: string | null): Promise<Omit<IssuePage, "isPrivate">> {
  const { owner, repo } = checked(project);
  if (after !== null && !CURSOR.test(after)) throw new ApiError("invalid_request", "after is not valid");
  if (filter !== null && filter !== "free" && filter !== "starter") throw new ApiError("invalid_request", "filter must be free or starter");
  const page = await (await deps.github()).listIssues(owner, repo, after, filter as IssueFilter | null);
  if (!page || page.isPrivate) throw new ApiError("not_found", `There is no public project called ${owner}/${repo} on GitHub.`);
  const { isPrivate: _, ...rest } = page;
  return rest;
}

export async function addProject(deps: ProjectDeps, user: User, project: ProjectRef): Promise<ProjectView> {
  const { owner, repo } = checked(project);
  const known = await deps.store.list(user.id);
  if (known.length >= MAX_PROJECTS && !known.some((p) => key(p) === key(project))) {
    throw new ApiError("invalid_request", `You can add ${MAX_PROJECTS} projects. Remove one first.`);
  }
  // Also finds the name as GitHub writes it, so that one project is never added twice.
  const board = await getBoard(deps, { owner, repo });
  const found = { owner: board.owner, repo: board.repo };
  await deps.store.add(user.id, found);
  return { ...found, openPulls: board.totalPulls, openIssues: board.totalIssues };
}

export const removeProject = (deps: ProjectDeps, user: User, project: ProjectRef): Promise<void> => deps.store.remove(user.id, checked(project));

/** Makes one of a project's pull requests available under /prs/:id, without putting it on a list. */
export async function openPull(deps: ProjectDeps, user: User, project: ProjectRef, number: number): Promise<{ id: string }> {
  checked(project);
  // Projects are checked to be public when they are added.
  const known = (await deps.store.list(user.id)).find((p) => key(p) === key(project));
  if (!known || !Number.isInteger(number) || number < 1) throw new ApiError("not_found", "no such pull request");
  return { id: await visitPull(deps.store, await deps.github(), user, { ...known, number }) };
}

/** Stores an open pull request of a public project as one the user looked at, and answers its id. */
export async function visitPull(store: Pick<ProjectStore, "visit">, github: Pick<GitHubRest, "getPull">, user: User, { owner, repo, number }: ProjectRef & { number: number }): Promise<string> {
  const pull = await github.getPull({ owner, repo, number }).catch((error: unknown) => {
    if (error instanceof GitHubError && error.status === 404) return null;
    throw error;
  });
  if (!pull?.open) throw new ApiError("not_found", "This pull request is no longer open.");
  const role: Role = pull.author?.toLowerCase() === user.login.toLowerCase() ? "author" : "reviewer";
  // Its address has the project's name of today. The one we were asked for may be older, and would store the pull request twice.
  const [, nowOwner = owner, nowRepo = repo] = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/pull\//.exec(pull.url) ?? [];
  return store.visit(user.id, role, { owner: nowOwner, repo: nowRepo, number, title: pull.title, url: pull.url, updatedAt: pull.updatedAt, ...(pull.author ? { author: pull.author } : {}) });
}

export type ProjectRoute = { name: "list" } | { name: "assigned" } | ({ name: "board"; after: string | null } & ProjectRef) | ({ name: "issues"; after: string | null; filter: string | null } & ProjectRef) | ({ name: "add" | "remove" | "changes" } & ProjectRef) | ({ name: "open" | "openIssue" | "labels" | "changeLabels"; number: number } & ProjectRef)
  | ({ name: "tickets"; after: string | null; filter: string | null } & ProjectRef) | ({ name: "openTicket"; key: string } & ProjectRef) | ({ name: "connectJira" | "disconnectJira" | "jiraPeople" | "setJiraPerson" } & ProjectRef);

/** `/projects`, `/projects/assigned`, `/projects/:owner/:repo`, and `/changes`, `/pulls/:number`, `/issues/:number`, `/labels/:number`, `/tickets/:key`, `/jira`, `/jira/people` or `/jira/me` after that. */
export function projectRoute(method: string, url: string): ProjectRoute {
  const { pathname, searchParams } = new URL(url);
  const parts = pathname.split("/").filter(Boolean);
  const [owner, repo, kind, number, extra] = parts.slice(parts.indexOf("projects") + 1);
  if (method === "GET" && !owner) return { name: "list" };
  if (method === "GET" && owner === "assigned" && !repo) return { name: "assigned" };
  if (repo && !kind) {
    if (method === "GET") return { name: "board", owner, repo, after: searchParams.get("after") };
    if (method === "PUT") return { name: "add", owner, repo };
    if (method === "DELETE") return { name: "remove", owner, repo };
  }
  if (method === "GET" && repo && kind === "issues" && !number) {
    return { name: "issues", owner, repo, after: searchParams.get("after"), filter: searchParams.get("filter") };
  }
  if (method === "GET" && repo && kind === "changes" && !number) return { name: "changes", owner, repo };
  if (method === "POST" && (kind === "pulls" || kind === "issues") && /^\d{1,9}$/.test(number ?? "") && !extra) {
    return { name: kind === "pulls" ? "open" : "openIssue", owner, repo, number: Number(number) };
  }
  if ((method === "GET" || method === "POST") && kind === "labels" && /^\d{1,9}$/.test(number ?? "") && !extra) {
    return { name: method === "GET" ? "labels" : "changeLabels", owner, repo, number: Number(number) };
  }
  if (repo && kind === "tickets" && !extra) {
    if (method === "GET" && !number) return { name: "tickets", owner, repo, after: searchParams.get("after"), filter: searchParams.get("filter") };
    if (method === "POST" && number) return { name: "openTicket", owner, repo, key: number };
  }
  if (repo && kind === "jira" && !number && (method === "PUT" || method === "DELETE")) {
    return { name: method === "PUT" ? "connectJira" : "disconnectJira", owner, repo };
  }
  if (repo && kind === "jira" && !extra) {
    if (method === "GET" && number === "people") return { name: "jiraPeople", owner, repo };
    if (method === "PUT" && number === "me") return { name: "setJiraPerson", owner, repo };
  }
  throw new ApiError("not_found", "no such endpoint");
}
