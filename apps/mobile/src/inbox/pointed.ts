// A link or a ticket's key in the user's words: what it points to, and how to open that here.
import type { Work } from "./auto.ts";
import { parseItem } from "./board.ts";
import { boardKey } from "./known.ts";
import type { IssueView, PrDetail, ProjectRef, PrSource } from "./types.ts";

export type Pointed = { /** As the user wrote it. */ text: string } & (
  | (ProjectRef & { kind: "pull" | "issue"; number: number })
  /** `host` is missing when only the key was written. */
  | { kind: "ticket"; key: string; host?: string }
);

const KEY = /^[A-Z][A-Z0-9_]{1,19}-\d{1,9}$/;
/** Around a link in a sentence. */
const EDGES = /^[<("'[]+|[>)"'\].,;:!?]+$/g;

function parseTicketLink(text: string): { key: string; host: string } | null {
  const [, host, rest] = /^(?:https?:\/\/)?([a-z\d.-]+\.[a-z]{2,}(?::\d+)?)(\/\S+)$/i.exec(text) ?? [];
  if (!host) return null;
  const key = (/\/(?:browse|issues)\/([a-z][\w]*-\d+)/i.exec(rest) ?? /[?&]selectedIssue=([a-z][\w]*-\d+)/i.exec(rest))?.[1].toUpperCase();
  return key && KEY.test(key) ? { key, host: host.toLowerCase() } : null;
}

function parsePointed(word: string): Pointed | null {
  const text = word.replace(EDGES, "");
  const item = parseItem(text);
  if (item) return { ...item, text };
  const ticket = parseTicketLink(text);
  if (ticket) return { kind: "ticket", ...ticket, text };
  return KEY.test(text) ? { kind: "ticket", key: text, text } : null;
}

const projectOf = (key: string): string => key.slice(0, key.lastIndexOf("-"));

/**
 * The first link, or a key that stands alone or belongs to a project whose tickets were seen.
 * Other words can look like a key, such as "UTF-8".
 */
export function pointedIn(words: string, seen: readonly string[] = []): Pointed | null {
  const found = words.split(/\s+/).flatMap((word) => parsePointed(word) ?? []);
  return found.find((p) => p.kind !== "ticket" || p.host || p.text === words.trim() || seen.some((key) => projectOf(key) === projectOf(p.key))) ?? null;
}

/** Whether it is all there: pasted, or typed with something after it. While someone types a number, the first digit is already a link. */
export function isWhole({ text }: Pointed, before: string, now: string): boolean {
  return now.length - before.length > 3 || /\s/.test(now[now.indexOf(text) + text.length] ?? "");
}

export const isBare = (pointed: Pointed): pointed is Extract<Pointed, { kind: "ticket" }> => pointed.kind === "ticket" && !pointed.host;

/** The words without the link. A key in the middle of a sentence belongs to it. */
export function without(words: string, pointed: Pointed): string {
  if (isBare(pointed) && words.trim() !== pointed.text) return words;
  return words.replace(pointed.text, "").replace(/ {2,}/g, " ").trim();
}

type Source = Pick<PrSource, "listProjects" | "addProject" | "openPull" | "openIssue" | "openTicket" | "listTickets" | "connectJira">;

/** What was opened, or `choose`: nobody knows yet which project the ticket belongs to. */
export type Opened = { id: string; onIssue: boolean } | { choose: ProjectRef[] };

const MAX_ASKED = 12;

/** Opens it here, and adds its project first when that is new. `into`: the project the user said a ticket belongs to. */
export async function openPointed(source: Source, pointed: Pointed, into?: ProjectRef): Promise<Opened> {
  const { items } = await source.listProjects();
  const add = async (project: ProjectRef) => {
    if (!items.some((p) => boardKey(p) === boardKey(project))) await source.addProject(project);
  };
  if (pointed.kind !== "ticket") {
    const project = { owner: pointed.owner, repo: pointed.repo };
    await add(project);
    const { id } = pointed.kind === "pull" ? await source.openPull(project, pointed.number) : await source.openIssue(project, pointed.number);
    return { id, onIssue: pointed.kind === "issue" };
  }
  const { key, host, text } = pointed;
  if (into) {
    await add(into);
    if (host) await source.connectJira(into, text);
    return { ...(await source.openTicket(into, key)), onIssue: true };
  }
  const homes = await Promise.all(
    items.slice(0, MAX_ASKED).map(async (project) => {
      const jira = (await source.listTickets(project, {}).catch(() => null))?.jira;
      return jira && jira.project === projectOf(key) && (!host || jira.host === host) ? project : null;
    }),
  );
  const home = homes.find((p) => p !== null);
  if (!home) return { choose: items.map(({ owner, repo }) => ({ owner, repo })) };
  return { ...(await source.openTicket(home, key)), onIssue: true };
}

export const workOfPull = ({ id, owner, repo, number, title, role }: PrDetail): Work => ({ kind: role === "reviewer" ? "review" : "mine", id, owner, repo, number, title });
export const workOfIssue = ({ id, owner, repo, number, title, ticket }: IssueView): Work => ({ kind: "issue", id, owner, repo, title, ...(ticket ? { ticket: ticket.key } : { number }) });
