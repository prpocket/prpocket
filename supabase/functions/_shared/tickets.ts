// Projects that keep their tickets in a public Jira instead of GitHub's issues.
// Everything is read live. Only which Jira a project uses is stored.
import { GitHubError, type GitHubRest } from "../../../packages/github/src/index.ts";
import type { IssueDetail } from "../../../packages/github/src/issues.ts";
import { ApiError } from "./errors.ts";
import type { User } from "./inbox.ts";
import type { IssueStore } from "./issues.ts";
import { browseUrl, isTicketKey, type Jira, type JiraRef, keysIn, numberOf, parseRef, projectLink, projectOf, refText, type TicketCard, type TicketPage, type TicketState, ticketLinks } from "./jira.ts";
import type { ProjectRef } from "./projects.ts";

export interface TicketStore {
  /** "host/PROJECT", "" when the user said it has none, null when it is not known. Undefined when the project isn't one of the user's. */
  jiraOf(userId: string, project: ProjectRef): Promise<string | null | undefined>;
  setJira(userId: string, project: ProjectRef, jira: string): Promise<void>;
}

export interface TicketDeps {
  store: TicketStore;
  jira: Jira;
  github: () => Promise<Pick<GitHubRest, "listMergedPulls">>;
}

export interface JiraView {
  host: string;
  /** The project there, such as WEB. */
  project: string;
  url: string;
}

const viewOf = (ref: JiraRef): JiraView => ({ host: ref.host, project: ref.key, url: browseUrl(ref) });
const notAdded = () => new ApiError("not_found", "This project is not on your list.");
const mustStop = (error: unknown): boolean => error instanceof GitHubError && (error.rateLimited || error.status === 401);
const say = (what: string, error: unknown) => console.error(`${what}:`, error instanceof Error ? error.message : error);

/**
 * The Jira that a project's merged pull requests are about. Open ones don't count, because
 * anyone can open them. Naming tickets in titles must be a habit: a single link is often to
 * someone else's Jira.
 */
export function jiraIn(merged: readonly { title: string; body: string }[]): JiraRef | null {
  const named = new Map<string, number>();
  for (const { title } of merged) for (const project of new Set(keysIn(title).map(projectOf))) named.set(project, (named.get(project) ?? 0) + 1);
  const linked = merged.flatMap(({ body }) => ticketLinks(body)).map(({ host, key }) => ({ host, key: projectOf(key) }));
  const times = (ref: JiraRef) => named.get(ref.key) ?? 0;
  const best = linked.reduce<JiraRef | null>((top, ref) => (top && times(top) >= times(ref) ? top : ref), null);
  return best && times(best) >= 2 ? best : null;
}

/** Null when none is found. That is no reason to fail: most projects have none. */
async function detect(deps: TicketDeps, { owner, repo }: ProjectRef): Promise<JiraRef | null> {
  try {
    const found = jiraIn(await (await deps.github()).listMergedPulls(owner, repo));
    const key = found && (await deps.jira.findProject(found));
    return found && key ? { host: found.host, key } : null;
  } catch (error) {
    if (mustStop(error)) throw error;
    say("could not look for a project's Jira", error);
    return null;
  }
}

/** The tickets of a project that aren't done. `jira` is null when it has none that we know of. */
export async function listTickets(deps: TicketDeps, user: User, project: ProjectRef, after: string | null, filter: string | null): Promise<{ jira: JiraView | null } & TicketPage> {
  if (filter !== null && filter !== "free") throw new ApiError("invalid_request", "filter must be free");
  const known = await deps.store.jiraOf(user.id, project);
  if (known === undefined) throw notAdded();
  let ref = known ? parseRef(known) : null;
  if (known === null) {
    ref = await detect(deps, project);
    if (ref) await deps.store.setJira(user.id, project, refText(ref));
  }
  if (!ref) return { jira: null, tickets: [] };
  const page = await deps.jira.listOpen(ref, { after, free: filter === "free" });
  if (!page) throw new ApiError("jira_error", `${ref.host} no longer shows ${ref.key} to the public.`);
  return { jira: viewOf(ref), ...page };
}

/** The user says which Jira it is, with a link to anything in it. */
export async function connectJira(deps: TicketDeps, user: User, project: ProjectRef, input: { url?: unknown }): Promise<{ jira: JiraView }> {
  if ((await deps.store.jiraOf(user.id, project)) === undefined) throw notAdded();
  const wanted = typeof input.url === "string" ? projectLink(input.url.slice(0, 2_000)) : null;
  if (!wanted) {
    throw new ApiError("invalid_request", "Paste a link to a ticket or a project, for example https://name.atlassian.net/browse/ABC-12. Addresses ending in atlassian.net or jira.com work, and issues.apache.org.");
  }
  const key = await deps.jira.findProject(wanted);
  if (!key) throw new ApiError("invalid_request", `${wanted.host} doesn't show a project called ${wanted.key} without signing in. PRPocket can only read public ones.`);
  const ref = { host: wanted.host, key };
  await deps.store.setJira(user.id, project, refText(ref));
  return { jira: viewOf(ref) };
}

export async function disconnectJira(deps: TicketDeps, user: User, project: ProjectRef): Promise<void> {
  if ((await deps.store.jiraOf(user.id, project)) === undefined) throw notAdded();
  // Not null, or it would be found again.
  await deps.store.setJira(user.id, project, "");
}

/** Makes a ticket available under /issues/:id. */
export async function openTicket(deps: TicketDeps & { issues: Pick<IssueStore, "visit"> }, user: User, project: ProjectRef, key: string): Promise<{ id: string }> {
  const known = await deps.store.jiraOf(user.id, project);
  const gone = new ApiError("not_found", "This ticket is not public, or it is gone.");
  if (!known || !isTicketKey(key) || projectOf(key) !== parseRef(known).key) throw gone;
  const card = await deps.jira.getCard({ host: parseRef(known).host, key });
  if (!card) throw gone;
  const ticket = refText({ host: parseRef(known).host, key: card.key });
  return { id: await deps.issues.visit(user.id, { owner: project.owner, repo: project.repo, number: null, ticket, title: card.title, url: card.url }) };
}

export interface TicketInfo {
  key: string;
  host: string;
  /** Missing when Jira could not be read. */
  state?: TicketState;
  assignee?: string;
  /** Why only its title is here. The work on it can go on. */
  problem?: string;
}

export type TicketDetail = IssueDetail & { ticket: TicketInfo };

/** A ticket in the shape of an issue, so that the rest works the same for both. */
export async function readTicket(
  jira: Jira,
  github: Pick<GitHubRest, "getDefaultBranch" | "findMentions">,
  row: ProjectRef & { ticket: string; title: string; url: string },
  login: string,
): Promise<TicketDetail> {
  const ref = parseRef(row.ticket);
  let problem = "";
  const [found, mentions, defaultBranch] = await Promise.all([
    jira.getTicket(ref).catch((error: unknown) => {
      problem = error instanceof ApiError ? error.message : "Jira could not be read.";
      return null;
    }),
    github.findMentions(row.owner, row.repo, ref.key).catch((error: unknown) => {
      if (mustStop(error)) throw error;
      say("could not look for pull requests about a ticket", error);
      return [];
    }),
    github.getDefaultBranch(row.owner, row.repo),
  ]);
  if (!found) problem ||= "This ticket is no longer public.";
  const isMine = (author: string) => author.toLowerCase() === login.toLowerCase();
  return {
    owner: row.owner,
    repo: row.repo,
    isPrivate: false,
    number: numberOf(ref.key),
    title: found?.title ?? row.title,
    url: found?.url ?? row.url,
    open: found?.state !== "done",
    canTriage: false,
    canClose: false,
    body: found?.body ?? "",
    author: found?.author ?? "Someone",
    createdAt: found?.createdAt ?? "",
    labels: [],
    assignees: found?.assignee ? [found.assignee] : [],
    // The user's own pull requests often mention other tickets. Only one named after this one solves it.
    pulls: mentions.filter((p) => p.inTitle || !isMine(p.author)).map(({ number, url, author }) => ({ number, url, author })),
    comments: found?.comments ?? [],
    totalComments: found?.totalComments ?? 0,
    defaultBranch,
    ticket: {
      key: ref.key,
      host: ref.host,
      ...(found ? { state: found.state, ...(found.assignee ? { assignee: found.assignee } : {}) } : { problem }),
    },
  };
}

export type LinkedTicket = Pick<TicketCard, "key" | "url"> & Partial<Pick<TicketCard, "title" | "state" | "assignee">> & {
  /** The pull request's title names it. */
  main: boolean;
};

const MAX_LINKED = 5;

/** The tickets a pull request is about, the one in its title first. */
export function linkedTickets(pull: { title: string; body?: string | null }, known: JiraRef | null): (JiraRef & { main: boolean })[] {
  const links = ticketLinks(pull.body ?? "");
  // A title has no address, so it counts only when a link or the user's own project says which Jira it is.
  const hostOf = (key: string) => (links.find((l) => l.key === key) ?? links.find((l) => projectOf(l.key) === projectOf(key)) ?? (known?.key === projectOf(key) ? known : null))?.host;
  const named = keysIn(pull.title).flatMap((key) => {
    const host = hostOf(key);
    return host ? [{ host, key, main: true }] : [];
  });
  const rest = links.filter((l) => !named.some((n) => n.key === l.key)).map((l) => ({ ...l, main: false }));
  return [...named, ...rest].slice(0, MAX_LINKED);
}

export async function prTickets(
  deps: { store: Pick<TicketStore, "jiraOf">; jira: Jira; github: () => Promise<Pick<GitHubRest, "getPull">> },
  user: User,
  row: ProjectRef & { number: number },
): Promise<{ tickets: LinkedTicket[] }> {
  const [pull, known] = await Promise.all([deps.github().then((github) => github.getPull(row)), deps.store.jiraOf(user.id, row)]);
  const found = linkedTickets(pull, known ? parseRef(known) : null);
  return {
    tickets: await Promise.all(
      found.map(async ({ main, ...ref }): Promise<LinkedTicket> => {
        const card = await deps.jira.getCard(ref).catch(() => null);
        if (!card) return { key: ref.key, url: browseUrl(ref), main };
        const { createdAt: _, ...shown } = card;
        return { ...shown, main };
      }),
    ),
  };
}
