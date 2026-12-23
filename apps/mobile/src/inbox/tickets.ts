// Tickets in a public Jira: their shapes, as docs/API.md has them, and what the app says about them.
import type { BoardPull, IssueView, ProjectRef } from "./types.ts";

export type TicketState = "todo" | "doing" | "done";

export interface TicketCard {
  key: string;
  url: string;
  title: string;
  state: TicketState;
  /** As Jira shows them, which is not a GitHub username. */
  assignee?: string;
  createdAt: string;
}

/** A ticket that a pull request links to. Only the key is there when Jira could not be read. */
export interface LinkedTicket extends Partial<Omit<TicketCard, "key" | "url">> {
  key: string;
  url: string;
  /** The pull request's title names it. */
  main: boolean;
}

export interface JiraView {
  host: string;
  project: string;
  url: string;
}

export interface TicketPage {
  /** Null when the project has no Jira that we know of. */
  jira: JiraView | null;
  total?: number;
  /** Not done, newest first. */
  tickets: TicketCard[];
  next?: string;
}

/** On an issue's page, when it is a ticket. */
export interface TicketInfo {
  key: string;
  host: string;
  state?: TicketState;
  assignee?: string;
  /** Why only its title could be shown. */
  problem?: string;
}

export interface TicketSource {
  getPrTickets(prId: string): Promise<{ tickets: LinkedTicket[] }>;
  listTickets(project: ProjectRef, options: { after?: string; free?: boolean }): Promise<TicketPage>;
  /** Makes a ticket readable like an issue, and answers the id to read it by. */
  openTicket(project: ProjectRef, key: string): Promise<{ id: string }>;
  /** `url` is a link to anything in the project's Jira. */
  connectJira(project: ProjectRef, url: string): Promise<{ jira: JiraView }>;
  disconnectJira(project: ProjectRef): Promise<void>;
}

export const TICKET_STATE: Record<TicketState, string> = { todo: "To do", doing: "In progress", done: "Done" };

/** "In progress · Mona Lisa has it" */
export const ticketFacts = ({ state, assignee }: { state?: TicketState; assignee?: string }): string =>
  state ? `${TICKET_STATE[state] ?? state} · ${assignee ? `${assignee} has it` : "nobody has it"}` : "Not shown to the public, or Jira didn't answer";

/** Whether one of these pull requests has the whole key in its title. */
export const isNamedIn = (key: string, pulls: readonly Pick<BoardPull, "title">[]): boolean =>
  pulls.some(({ title }) => [...title.toUpperCase().matchAll(/[A-Z][A-Z0-9_]*-\d+/g)].some(([found]) => found === key));

/** Adds the next page. A ticket made in between can move others to it again. */
export function addTickets(shown: TicketPage, page: TicketPage): TicketPage {
  const tickets = new Map([...shown.tickets, ...page.tickets].map((t) => [t.key, t]));
  return { ...page, tickets: [...tickets.values()] };
}

/** "Issue #12" or "WEB-12", for a title. */
export const workName = ({ number, ticket }: Pick<IssueView, "number" | "ticket">): string => ticket?.key ?? `Issue #${number}`;
