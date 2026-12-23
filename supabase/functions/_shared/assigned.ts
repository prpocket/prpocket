// What is assigned to the user: issues in any public project on GitHub, and tickets in the public
// Jiras of their projects. Read live. Only who they are in each Jira is stored, because they say so once.
import { GitHubError, type GitHubRest } from "../../../packages/github/src/index.ts";
import type { AssignedIssue, AssignedPull } from "../../../packages/github/src/assigned.ts";
import type { Label } from "../../../packages/github/src/board.ts";
import type { Mention } from "../../../packages/github/src/mentions.ts";
import { ApiError } from "./errors.ts";
import { toApiError, type User } from "./inbox.ts";
import type { IssueStore } from "./issues.ts";
import { type AssignedTicket, isValue, type JiraPeople, type JiraPerson, type JiraRef, numberOf, parseRef, projectOf, refText, type TicketState } from "./jira.ts";
import type { ProjectRef } from "./projects.ts";

/** One of the user's projects that uses a Jira. */
export interface JiraProject extends ProjectRef {
  /** "host/PROJECT" */
  jira: string;
  /** Who they are there. False when they have no name there, null when they didn't say. */
  person: JiraPerson | false | null;
}

export interface AssignedStore {
  /** In the order they were added. */
  jiraProjects(userId: string): Promise<JiraProject[]>;
  /** For all of the user's projects in that Jira. */
  setPerson(userId: string, host: string, person: JiraPerson | false): Promise<void>;
  /** The user's own pull requests that the app has a page for. */
  ownPulls(userId: string): Promise<(ProjectRef & { id: string; number: number })[]>;
}

export interface AssignedDeps {
  store: AssignedStore;
  issues: Pick<IssueStore, "started">;
  jira: JiraPeople;
  github: () => Promise<Pick<GitHubRest, "listAssigned" | "findManyMentions">>;
}

export interface AssignedItem extends ProjectRef {
  number: number;
  /** A ticket's key. `number` is then the one in it. */
  ticket?: string;
  title: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  labels: Label[];
  /** Only for a ticket. */
  state?: TicketState;
  /** Its id under /issues, once the user started on it. */
  startedId?: string;
  /** An open pull request that is about it, the user's own if there is one. */
  pull?: AssignedPull & { mine: boolean; /** Its id under /prs. */ id?: string };
}

/** A Jira that the user's projects use. */
export interface AssignedJira {
  host: string;
  /** One of those projects, to choose the name with. */
  project: ProjectRef;
  /** The user's name there. Null when they have none, missing when they didn't say. */
  name?: string | null;
}

export interface AssignedView {
  /** Newest activity first. */
  items: AssignedItem[];
  /** Whether there are more than these. */
  more: boolean;
  jiras: AssignedJira[];
  /** What could not be read. The rest is still here. */
  problems: { source: string; message: string }[];
}

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const idOf = ({ owner, repo, number, ticket }: ProjectRef & { number?: number | null; ticket?: string | null }): string => `${owner}/${repo} ${ticket ?? number}`.toLowerCase();

function byHost(projects: JiraProject[]): Map<string, { ref: JiraRef; project: JiraProject }[]> {
  const sites = new Map<string, { ref: JiraRef; project: JiraProject }[]>();
  for (const project of projects) {
    const ref = parseRef(project.jira);
    sites.set(ref.host, [...(sites.get(ref.host) ?? []), { ref, project }]);
  }
  return sites;
}

/** Someone may have added a second project of the same Jira after they said who they are. */
const personAt = (site: { project: JiraProject }[]): JiraProject["person"] => site.map(({ project }) => project.person).find((person) => person !== null) ?? null;

/** Tickets are looked up on GitHub in one request, which gets slow when there are many. */
const MAX_LOOKED_UP = 20;

export async function listAssigned(deps: AssignedDeps, user: User): Promise<AssignedView> {
  const [projects, started, ownPulls] = await Promise.all([deps.store.jiraProjects(user.id), deps.issues.started(user.id), deps.store.ownPulls(user.id)]);
  const sites = byHost(projects);
  const startedIds = new Map(started.map((row) => [idOf(row), row.id]));
  const pullIds = new Map(ownPulls.map((row) => [idOf(row), row.id]));
  const problems: AssignedView["problems"] = [];
  let more = false;

  /** A source that can't be read must not hide the others. Only GitHub asking for a new sign-in stops everything. */
  const reading = async (source: string, read: () => Promise<AssignedItem[]>): Promise<AssignedItem[]> => {
    try {
      return await read();
    } catch (error) {
      if (error instanceof GitHubError && error.status === 401) throw error;
      const known = toApiError(error);
      if (!(known instanceof ApiError)) throw error;
      problems.push({ source, message: known.message });
      return [];
    }
  };
  const withStart = <T extends AssignedItem>(item: T, id: string | undefined): T => (id ? { ...item, startedId: id } : item);
  const chosen = (of: ProjectRef, own: AssignedPull | undefined, others: AssignedPull | undefined): Pick<AssignedItem, "pull"> => {
    const pull = own ?? others;
    if (!pull) return {};
    const { number, url, author } = pull;
    const id = own && pullIds.get(idOf({ ...of, number }));
    return { pull: { number, url, author, mine: own !== undefined, ...(id ? { id } : {}) } };
  };
  const isMine = ({ author }: AssignedPull) => same(author, user.login);

  const issues = reading("GitHub", async () => {
    const found = await (await deps.github()).listAssigned(user.login);
    more ||= found.more;
    return found.issues.map(({ closing, mentioning, ...issue }: AssignedIssue) =>
      withStart({ ...issue, ...chosen(issue, closing.find(isMine) ?? mentioning.find(isMine), closing[0]) }, startedIds.get(idOf(issue))));
  });

  const tickets = [...sites].flatMap(([host, site]) => {
    const person = personAt(site);
    if (!person) return [];
    return reading(host, async () => {
      const { found, gone, more: others } = await ticketsOf(deps.jira, site.map(({ ref }) => ref), person.id);
      more ||= others;
      if (gone.length > 0) problems.push({ source: host, message: `${host} no longer shows ${gone.join(" and ")} to the public.` });
      const items = found.map((ticket) => {
        const homes = site.filter(({ ref }) => ref.key === projectOf(ticket.key)).map(({ project }) => project);
        const startedIn = (p: ProjectRef) => startedIds.get(idOf({ ...p, ticket: refText({ host, key: ticket.key }) }));
        // Two projects can share their tickets. Where the user already works on it is the right one.
        const { owner, repo } = homes.find(startedIn) ?? homes[0] ?? site[0].project;
        const { key, title, url, state, createdAt, updatedAt } = ticket;
        const item: AssignedItem & { ticket: string } = { owner, repo, number: numberOf(key), ticket: key, title, url, state, createdAt, updatedAt, labels: [] };
        return withStart(item, startedIn(item));
      });
      const mentions = await mentionsOf(deps, items);
      return items.map((item, i) => {
        const about: Mention[] = mentions[i] ?? [];
        // The user's own pull requests often mention other tickets. Only one named after this one solves it.
        return { ...item, ...chosen(item, about.find((p) => isMine(p) && p.inTitle), about.find((p) => !isMine(p))) };
      });
    });
  });

  const items = (await Promise.all([issues, ...tickets])).flat();
  return {
    items: items.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    more,
    jiras: [...sites].map(([host, site]) => {
      const [{ project: { owner, repo } }] = site;
      const person = personAt(site);
      return { host, project: { owner, repo }, ...(person === null ? {} : { name: person ? person.name : null }) };
    }),
    problems,
  };
}

async function ticketsOf(jira: JiraPeople, refs: JiraRef[], id: string): Promise<{ found: AssignedTicket[]; gone: string[]; more: boolean }> {
  const all = await jira.listAssigned(refs, id);
  if (all) return { found: all.tickets, gone: [], more: all.more };
  // Some Jiras refuse the whole search when one of the projects is gone.
  const each = refs.length === 1 ? [null] : await Promise.all(refs.map((ref) => jira.listAssigned([ref], id)));
  return {
    found: each.flatMap((page) => page?.tickets ?? []),
    gone: refs.filter((_, i) => !each[i]).map((ref) => ref.key),
    more: each.some((page) => page?.more),
  };
}

/** Empty when GitHub doesn't answer: the tickets are still worth showing. */
async function mentionsOf({ github }: AssignedDeps, items: (ProjectRef & { ticket: string })[]): Promise<Mention[][]> {
  if (items.length === 0) return [];
  try {
    return await (await github()).findManyMentions(items.slice(0, MAX_LOOKED_UP).map(({ owner, repo, ticket }) => ({ owner, repo, key: ticket })));
  } catch (error) {
    if (!(error instanceof GitHubError) || error.status === 401) throw error;
    console.error("could not look for pull requests about tickets:", error.message);
    return [];
  }
}

/** The Jira of one of the user's projects. */
async function jiraAt(store: AssignedStore, user: User, { owner, repo }: ProjectRef): Promise<{ ref: JiraRef; person: JiraProject["person"] }> {
  const sites = byHost(await store.jiraProjects(user.id));
  for (const site of sites.values()) {
    const found = site.find(({ project }) => same(project.owner, owner) && same(project.repo, repo));
    if (found) return { ref: found.ref, person: personAt(site) };
  }
  throw new ApiError("not_found", "This project is not on your list, or it has no Jira.");
}

const hidden = ({ host, key }: JiraRef) => new ApiError("jira_error", `${host} no longer shows ${key} to the public.`);

export interface JiraNames {
  host: string;
  /** As in `AssignedJira`. */
  name?: string | null;
  people: JiraPerson[];
}

/** Who has tickets in the project's Jira, for the user to say which of them they are. */
export async function listJiraPeople({ store, jira }: Pick<AssignedDeps, "store" | "jira">, user: User, project: ProjectRef): Promise<JiraNames> {
  const { ref, person } = await jiraAt(store, user, project);
  const people = await jira.listPeople(ref);
  if (!people) throw hidden(ref);
  return { host: ref.host, ...(person === null ? {} : { name: person ? person.name : null }), people: people.sort((a, b) => a.name.localeCompare(b.name, "en")) };
}

/** The user says who they are in that Jira: an id from the list, a name as it is written there, or null for nobody. */
export async function setJiraPerson({ store, jira }: Pick<AssignedDeps, "store" | "jira">, user: User, project: ProjectRef, { person }: { person?: unknown }): Promise<{ host: string; name: string | null }> {
  const { ref } = await jiraAt(store, user, project);
  const { host } = ref;
  if (person === null) {
    await store.setPerson(user.id, host, false);
    return { host, name: null };
  }
  const who = typeof person === "string" ? person.trim() : "";
  if (!isValue(who)) throw new ApiError("invalid_request", "Write your name as this Jira shows it.");
  const found = await jira.findPeople(ref, who);
  if (!found) throw hidden(ref);
  const me = found.find(({ id }) => id === who) ?? (found.length === 1 ? found[0] : undefined);
  if (me) {
    await store.setPerson(user.id, host, me);
    return { host, name: me.name };
  }
  throw new ApiError("invalid_request", found.length > 1
    ? `${host} has several people called ${who}. Choose yours in the list, or write your username there.`
    : `Nobody called ${who} has a ticket on ${host} yet. Write the name as it is shown there, or come back when a ticket is assigned to you.`);
}
