// What is assigned to the user, on GitHub and in the public Jiras of their projects: the shapes, as
// docs/API.md has them, the requests, and what the app says about them.
import { pendingId } from "./known.ts";
import { timeAgo } from "./logic.ts";
import type { Pointed } from "./pointed.ts";
import { TICKET_STATE, type TicketState } from "./tickets.ts";
import type { Label, ProjectRef } from "./types.ts";

export interface AssignedItem extends ProjectRef {
  number: number;
  /** A ticket's key. */
  ticket?: string;
  title: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  labels: Label[];
  state?: TicketState;
  /** Its id, once the user started on it. */
  startedId?: string;
  /** An open pull request that is about it. `id`: the app has a page for it. */
  pull?: { number: number; url: string; author: string; mine: boolean; id?: string };
}

export interface AssignedJira {
  host: string;
  /** One of the user's projects that use it. */
  project: ProjectRef;
  /** The user's name there. Null when they have none, missing when they didn't say. */
  name?: string | null;
}

export interface Assigned {
  /** Newest activity first. */
  items: AssignedItem[];
  more: boolean;
  jiras: AssignedJira[];
  /** What could not be read. */
  problems: { source: string; message: string }[];
}

export interface JiraPerson {
  id: string;
  name: string;
}

export interface JiraNames {
  host: string;
  name?: string | null;
  people: JiraPerson[];
}

export interface AssignedSource {
  /** Null from an older backend. */
  listAssigned(): Promise<Assigned | null>;
  /** Who has tickets in the project's Jira. */
  listJiraPeople(project: ProjectRef): Promise<JiraNames>;
  /** An id from that list, a name as it is written there, or null when the user has none. */
  setJiraPerson(project: ProjectRef, person: string | null): Promise<{ host: string; name: string | null }>;
}

type Call = (path: string, method: "GET" | "POST" | "PUT" | "DELETE", payload?: unknown) => Promise<unknown>;

export function assignedCalls(call: Call, projectPath: (project: ProjectRef, rest: string) => string, unexpected: () => Error): AssignedSource {
  return {
    async listAssigned() {
      const found = (await call("/projects/assigned", "GET").catch((error: { status?: number }) => {
        if (error.status === 404) return null;
        throw error;
      })) as Assigned | null;
      if (found && ![found.items, found.jiras, found.problems].every(Array.isArray)) throw unexpected();
      return found;
    },
    async listJiraPeople(project) {
      const names = (await call(projectPath(project, "/jira/people"), "GET")) as JiraNames | null;
      if (!Array.isArray(names?.people)) throw unexpected();
      return names;
    },
    async setJiraPerson(project, person) {
      const set = (await call(projectPath(project, "/jira/me"), "PUT", { person })) as { host: string; name: string | null } | null;
      if (typeof set?.host !== "string") throw unexpected();
      return set;
    },
  };
}

/** Jira is slow, and what is assigned seldom changes. */
const RECENT_MS = 5 * 60_000;
export const isRecent = (at: number, changedAt: number, now: number): boolean => at > changedAt && now >= at && now - at < RECENT_MS;

const YEAR_MS = 365 * 24 * 60 * 60_000;

/** Where nothing happened for a year is probably not waiting for anyone, so it stands apart. */
export function byAge(items: readonly AssignedItem[], now: number): { recent: AssignedItem[]; older: AssignedItem[] } {
  const isOld = ({ updatedAt }: AssignedItem) => now - Date.parse(updatedAt) > YEAR_MS;
  return { recent: items.filter((item) => !isOld(item)), older: items.filter(isOld) };
}

export const nameOf = ({ repo, number, ticket }: AssignedItem): string => `${repo} ${ticket ?? `#${number}`}`;

/** "notes-app #12 · 3 d ago", from when it was made. */
export const factsOf = (item: AssignedItem, now: number): string => [nameOf(item), item.state && TICKET_STATE[item.state], timeAgo(item.createdAt, now)].filter(Boolean).join(" · ");

/** What was done about it so far. Someone else's pull request may already solve it. */
export function progressOf({ startedId, pull }: AssignedItem): { icon: "git-pull-request" | "git-branch"; text: string; own: boolean }[] {
  if (pull?.mine) return [{ icon: "git-pull-request", text: `Your pull request #${pull.number}`, own: true }];
  return [
    ...(startedId ? [{ icon: "git-branch" as const, text: "You started on it", own: true }] : []),
    ...(pull ? [{ icon: "git-pull-request" as const, text: `${pull.author} has a pull request, #${pull.number}`, own: false }] : []),
  ];
}

/** The page it leads to: the user's own pull request before the issue. Null for a ticket that has to be opened first. */
export function pageOf(item: AssignedItem): { kind: "pull" | "issue"; id: string } | null {
  if (item.pull?.mine && item.pull.id) return { kind: "pull", id: item.pull.id };
  if (item.startedId) return { kind: "issue", id: item.startedId };
  return item.ticket ? null : { kind: "issue", id: pendingId(item, item.number) };
}

/** The same as a link to it, for the AI's box. A ticket comes with the project it belongs to. */
export function pointTo(item: AssignedItem): { pointed: Pointed; into?: ProjectRef } {
  const { owner, repo, number, ticket, pull } = item;
  if (pull?.mine) return { pointed: { kind: "pull", owner, repo, number: pull.number, text: `${owner}/${repo}#${pull.number}` } };
  if (ticket) return { pointed: { kind: "ticket", key: ticket, text: ticket }, into: { owner, repo } };
  return { pointed: { kind: "issue", owner, repo, number, text: `${owner}/${repo}#${number}` } };
}

/** The Jiras that nobody was asked about yet. */
export const nameless = ({ jiras }: Assigned): AssignedJira[] => jiras.filter(({ name }) => name === undefined);

/** Those whose name has every word. */
export function findPeople(people: readonly JiraPerson[], query: string): JiraPerson[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return people.filter(({ name }) => words.every((word) => name.toLowerCase().includes(word)));
}
