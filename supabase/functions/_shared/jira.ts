// Reading public Jiras, signed in to none of them. Which Jira is asked depends on text
// from strangers, so only Atlassian's own addresses and Apache's server are ever
// contacted, and every address is built here from parts that were checked.
import { ApiError } from "./errors.ts";

/** A ticket ("WEB-12") or a project ("WEB") in one Jira. Stored as "host/key". */
export interface JiraRef {
  host: string;
  key: string;
}

export type TicketState = "todo" | "doing" | "done";

export interface TicketCard {
  key: string;
  url: string;
  title: string;
  state: TicketState;
  /** Who has it, as Jira shows them. That is not a GitHub username. */
  assignee?: string;
  createdAt: string;
}

export interface Ticket extends TicketCard {
  /** Markdown. */
  body: string;
  author: string;
  /** The newest ones, oldest first. */
  comments: { author: string; isBot: boolean; body: string; at: string; url: string }[];
  totalComments: number;
}

export interface TicketPage {
  /** Only some Jiras say how many there are. */
  total?: number;
  tickets: TicketCard[];
  next?: string;
}

/** Null always means that there is no such thing, or that it isn't public. */
export interface Jira {
  /** The project's key as Jira writes it. */
  findProject(project: JiraRef): Promise<string | null>;
  getCard(ticket: JiraRef): Promise<TicketCard | null>;
  getTicket(ticket: JiraRef): Promise<Ticket | null>;
  /** Those that aren't done, newest first. `free`: only those nobody has. */
  listOpen(project: JiraRef, options: { after: string | null; free: boolean }): Promise<TicketPage | null>;
}

/** Someone in one Jira. `id` is what searches there know them by. */
export interface JiraPerson {
  id: string;
  name: string;
}

export type AssignedTicket = Omit<TicketCard, "assignee"> & { updatedAt: string };

/** Who has what. Null means the same as in `Jira`. */
export interface JiraPeople {
  /** Who has a ticket in the project, those with the newest activity. */
  listPeople(project: JiraRef): Promise<JiraPerson[] | null>;
  /** Everyone in that Jira who has a ticket and goes by exactly this name, username or id. */
  findPeople(project: JiraRef, who: string): Promise<JiraPerson[] | null>;
  /** Their tickets that aren't done in these projects of one Jira, newest activity first. */
  listAssigned(projects: readonly JiraRef[], id: string): Promise<{ tickets: AssignedTicket[]; more: boolean } | null>;
}

const APACHE = "issues.apache.org";
const CLOUD = /^[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.(?:atlassian\.net|jira\.com)$/;
const TICKET = /^[A-Z][A-Z0-9_]{1,19}-\d{1,9}$/;
const PROJECT = /^[A-Z][A-Z0-9_]{1,19}$/;
const CURSOR = /^[\w+/=-]{1,2000}$/;

export const isHost = (host: string): boolean => host === APACHE || CLOUD.test(host);
export const isTicketKey = (key: string): boolean => TICKET.test(key);
export const projectOf = (key: string): string => key.replace(/-\d+$/, "");
export const numberOf = (key: string): number => Number(key.slice(key.lastIndexOf("-") + 1));

export const refText = ({ host, key }: JiraRef): string => `${host}/${key}`;

/** Reads what `refText` wrote. */
export function parseRef(text: string): JiraRef {
  const [host, key, extra] = text.split("/");
  if (!isHost(host) || extra !== undefined || !(TICKET.test(key) || PROJECT.test(key))) throw new Error("not a Jira ticket or project");
  return { host, key };
}

function base({ host, key }: JiraRef): string {
  parseRef(`${host}/${key}`);
  return host === APACHE ? `https://${host}/jira` : `https://${host}`;
}

export const browseUrl = (ref: JiraRef): string => `${base(ref)}/browse/${ref.key}`;

/** The project that a pasted link is about: a ticket's, a board's or the project's own page. */
export function projectLink(text: string): JiraRef | null {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
  } catch {
    return null;
  }
  if (!isHost(url.hostname)) return null;
  const named = /\/(?:browse|projects)\/([^/]+)/.exec(url.pathname)?.[1] ?? url.searchParams.get("projectKey") ?? "";
  const key = projectOf(named.toUpperCase());
  return PROJECT.test(key) ? { host: url.hostname, key } : null;
}

/** The tickets a pull request's description links to, each once. */
export function ticketLinks(markdown: string): JiraRef[] {
  // A template's own hints are hidden in comments.
  const text = markdown.replace(/<!--[\s\S]*?(-->|$)/g, "");
  const found = new Map<string, JiraRef>();
  for (const [, name, folder, key] of text.matchAll(/https?:\/\/([a-z\d.-]+)(\/jira)?\/browse\/([A-Z][A-Z0-9_]*-\d+)(?![\w-])/gi)) {
    const ref = { host: name.toLowerCase(), key: key.toUpperCase() };
    if (isHost(ref.host) && isTicketKey(ref.key) && (folder !== undefined) === (ref.host === APACHE)) found.set(refText(ref), ref);
  }
  return [...found.values()];
}

/** Words in a title that look like tickets. "UTF-8" does too, so check them against known projects. */
export const keysIn = (title: string): string[] => [...new Set(title.match(/(?<![\w-])[A-Z][A-Z0-9_]{1,19}-\d{1,9}(?![\w-])/g) ?? [])];

/** A value in a search. Between the quotes nothing is a word of the search, once these two signs are escaped. */
export function quoted(value: string): string {
  if (!isValue(value)) throw new Error("not a value to search for");
  return `"${value.replace(/[\\"]/g, "\\$&")}"`;
}
export const isValue = (value: string): boolean => value !== "" && value.length <= 200 && !/[\p{Cc}\u2028\u2029]/u.test(value);

const TIMEOUT_MS = 8_000;
const MAX_BYTES = 2_000_000;
const PAGE = 30;
const MAX_TEXT = 12_000;
const CARD = "summary,status,assignee,created";

type Raw = Record<string, any>;
const unavailable = () => new ApiError("jira_error", "Jira didn't answer. Try again in a moment.");

async function readSmall(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  for (let size = 0; ; ) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error("the answer is too big");
    }
    text += decoder.decode(value, { stream: true });
  }
}

/** Jira writes "-0800", which not every phone can read. */
const timeOf = (value: unknown): string => new Date(String(value).replace(/([+-]\d\d)(\d\d)$/, "$1:$2")).toISOString();
const nameOf = (person: Raw | null | undefined): string => String(person?.displayName ?? "Someone").slice(0, 100);

/** By the category's key: a status can have any name, in any language. */
function stateOf(status: Raw | null | undefined): TicketState {
  const category = status?.statusCategory?.key;
  return category === "done" ? "done" : category === "indeterminate" ? "doing" : "todo";
}

function toCard(host: string, issue: Raw): TicketCard {
  const { summary, status, assignee, created } = issue.fields as Raw;
  // Jira answers with the new key of a ticket that was moved.
  const key = String(issue.key);
  return {
    key,
    url: browseUrl({ host, key }),
    title: String(summary),
    state: stateOf(status),
    ...(assignee ? { assignee: nameOf(assignee) } : {}),
    createdAt: timeOf(created),
  };
}

function peopleIn(page: Raw): JiraPerson[] {
  const found = new Map<string, JiraPerson>();
  for (const { fields } of (page.issues ?? []) as Raw[]) {
    // Atlassian's own Jiras know people by an id, servers by a username.
    const id: unknown = fields?.assignee?.accountId ?? fields?.assignee?.name;
    if (typeof id === "string" && isValue(id)) found.set(id, { id, name: nameOf(fields.assignee) });
  }
  return [...found.values()];
}

export function publicJira(fetcher: typeof fetch = fetch, timeoutMs = TIMEOUT_MS): Jira & JiraPeople {
  async function read(ref: JiraRef, path: string, query: Record<string, string> = {}): Promise<Raw | null> {
    const url = `${base(ref)}/rest/api/2/${path}?${new URLSearchParams(query)}`;
    let response: Response;
    let text: string;
    try {
      response = await fetcher(url, {
        // Never followed: it could lead anywhere.
        redirect: "manual",
        // Otherwise Jira guesses a language from where the backend is.
        headers: { Accept: "application/json", "Accept-Language": "en", "X-Force-Accept-Language": "true" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      text = await readSmall(response);
    } catch (error) {
      console.error(`${ref.host}:`, error instanceof Error ? error.message : error);
      throw unavailable();
    }
    if (response.status === 429) throw new ApiError("rate_limited", "Jira's rate limit was reached", Number(response.headers.get("Retry-After")) || 60);
    // A private Jira sends visitors to its sign-in page. 400 is a search in a project that isn't there.
    if ((response.status >= 300 && response.status < 400) || [400, 401, 403, 404].includes(response.status)) return null;
    try {
      if (response.ok) return JSON.parse(text) as Raw;
    } catch {
      // Handled below.
    }
    console.error(`${ref.host} answered ${response.status}`);
    throw unavailable();
  }
  const search = (project: JiraRef, jql: string, fields: string, most: number) =>
    read(project, project.host === APACHE ? "search" : "search/jql", { jql, fields, maxResults: String(most) });

  return {
    async listPeople(project) {
      const page = await search(project, `project = ${quoted(project.key)} AND assignee IS NOT EMPTY ORDER BY updated DESC`, "assignee", 100);
      return page && peopleIn(page);
    },
    async findPeople(project, who) {
      const page = await search(project, `assignee = ${quoted(who)} ORDER BY updated DESC`, "assignee", 50);
      return page && peopleIn(page);
    },
    async listAssigned(projects, id) {
      const [first] = projects;
      if (projects.some((p) => p.host !== first.host || !PROJECT.test(p.key))) throw new Error("these projects are not in one Jira");
      const keys = projects.map((p) => quoted(p.key)).join(", ");
      const page = await search(first, `project in (${keys}) AND assignee = ${quoted(id)} AND statusCategory != Done ORDER BY updated DESC`, `${CARD},updated`, PAGE);
      if (!page) return null;
      const issues = (page.issues ?? []) as Raw[];
      return {
        tickets: issues.map((issue) => {
          const { assignee: _, ...card } = toCard(first.host, issue);
          return { ...card, updatedAt: timeOf(issue.fields.updated) };
        }),
        more: Boolean(page.nextPageToken) || Number(page.total ?? 0) > issues.length,
      };
    },
    async findProject(project) {
      const key = (await read(project, `project/${project.key}`))?.key;
      return typeof key === "string" && PROJECT.test(key) ? key : null;
    },
    async getCard(ticket) {
      const issue = await read(ticket, `issue/${ticket.key}`, { fields: CARD });
      return issue && toCard(ticket.host, issue);
    },
    async getTicket(ticket) {
      const [issue, talk] = await Promise.all([
        read(ticket, `issue/${ticket.key}`, { fields: `${CARD},description,reporter` }),
        read(ticket, `issue/${ticket.key}/comment`, { maxResults: String(PAGE), orderBy: "-created" }),
      ]);
      if (!issue) return null;
      const card = toCard(ticket.host, issue);
      return {
        ...card,
        body: toMarkdown(issue.fields.description),
        author: nameOf(issue.fields.reporter),
        comments: ((talk?.comments ?? []) as Raw[]).reverse().map((c) => ({
          author: nameOf(c.author),
          isBot: c.author?.accountType === "app" || /\bbot$/i.test(nameOf(c.author)),
          body: toMarkdown(c.body),
          at: timeOf(c.created),
          url: `${card.url}?focusedCommentId=${encodeURIComponent(String(c.id))}`,
        })),
        totalComments: Number(talk?.total ?? 0),
      };
    },
    async listOpen(project, { after, free }) {
      if (after !== null && !CURSOR.test(after)) throw new ApiError("invalid_request", "after is not valid");
      const apache = project.host === APACHE;
      const jql = `project = "${project.key}" AND statusCategory != Done${free ? " AND assignee IS EMPTY" : ""} ORDER BY created DESC`;
      // Atlassian's own Jiras count pages with a token, servers with a number.
      const page = await read(project, apache ? "search" : "search/jql", {
        jql,
        fields: CARD,
        maxResults: String(PAGE),
        ...(after ? { [apache ? "startAt" : "nextPageToken"]: after } : {}),
      });
      if (!page) return null;
      const issues = (page.issues ?? []) as Raw[];
      const seen = Number(page.startAt ?? 0) + issues.length;
      const next = apache ? (issues.length > 0 && seen < Number(page.total) ? String(seen) : null) : page.nextPageToken;
      return {
        tickets: issues.map((issue) => toCard(project.host, issue)),
        ...(typeof page.total === "number" ? { total: page.total } : {}),
        ...(next ? { next: String(next) } : {}),
      };
    },
  };
}

/** People refer to the points of a numbered list by number, so they are counted. */
function listOf(lines: string): string {
  let count = 0;
  return lines.replace(/^[ \t]*([*#]+|-)[ \t]+/gm, (_, marks: string) => (marks === "#" ? `${++count}. ` : `${"  ".repeat(marks.length - 1)}- `));
}

const fenceFor = (code: string): string => "`".repeat(Math.max(3, ...(code.match(/`+/g) ?? []).map((run) => run.length + 1)));

/** Jira's own markup as Markdown, which the app and Claude read. Anything unusual is left as it was written. */
export function toMarkdown(markup: unknown): string {
  if (typeof markup !== "string") return "";
  // Set aside first, because nothing in code is markup.
  const code: string[] = [];
  const keep = (written: string) => `\u0000${code.push(written) - 1}\u0000`;
  return markup
    .slice(0, MAX_TEXT)
    .replace(/\u0000/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\{(code|noformat)(?::([^}\n]*))?\}([\s\S]*?)\{\1\}/g, (_, _kind, options: string | undefined, written: string) => {
      const language = /^[a-z\d+#-]+$/i.exec(options?.split("|")[0] ?? "")?.[0] ?? "";
      const fence = fenceFor(written);
      return `\n${keep(`${fence}${language}\n${written.replace(/^\n+|\s+$/g, "")}\n${fence}`)}\n`;
    })
    .replace(/\{\{([^\n]+?)\}\}(?!\})/g, (_, written: string) => keep(written.includes("`") ? written : `\`${written}\``))
    .replace(/\{quote\}([\s\S]*?)\{quote\}/g, (_, written: string) => `\n${written.trim().replace(/^/gm, "> ")}\n`)
    .replace(/^bq\. /gm, "> ")
    .replace(/\{(?:code|noformat|quote|color|panel|anchor|toc)(?::[^}\n]*)?\}/g, "")
    // Lists before headings, which turn into the same sign.
    .replace(/^(?:[ \t]*(?:[*#]+|-)[ \t]+\S.*(?:\n|$))+/gm, listOf)
    .replace(/^[ \t]*h([1-6])\.[ \t]+/gm, (_, level: string) => `${"#".repeat(Number(level))} `)
    .replace(/(^|[\s(>])\*(\S(?:[^*\n]*[^\s*])?)\*(?![\w*])/gm, "$1**$2**")
    .replace(/!([^\s!|]+\.(?:png|jpe?g|gif|webp|svg|mp4|mov))(?:\|[^!\n]*)?!/gi, "(image: $1)")
    .replace(/\[~[^\]\n]+\]/g, "(someone)")
    .replace(/\[(https?:\/\/[^\]|\s]+)\]/g, "$1")
    .replace(/\[([^\]|\n]+)\|[ \t]*(https?:\/\/[^\]|\s]+)[ \t]*(?:\|[^\]\n]*)?\]/g, (_, label: string, url: string) =>
      label.trim() === url ? url : `[${label.trim()}](${url.replace(/\)/g, "%29")})`)
    .replace(/^\|\|.*$/gm, (row) => row.replace(/\|\|/g, "|"))
    // A name such as List<String>, which would otherwise vanish as HTML.
    .replace(/<\/?[a-z!](?:[^<>\n`]|<[^<>\n`]*>)*>/gi, "`$&`")
    .replace(/\\([{}[\]*_|!-])/g, "$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .replace(/\u0000(\d+)\u0000/g, (_, n: string) => code[Number(n)]);
}
