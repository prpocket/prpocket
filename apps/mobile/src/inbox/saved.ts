// The last known lists, as they are kept on the phone: enough to show something at once.
// Only what the lists themselves say. Never an instruction, a comment, code or a token.
import { type Profile, readProfile } from "../profile/profile.ts";
import type { NewsItem, PrSummary, ProjectRef, ProjectView, Role, StartedIssue } from "./types.ts";

export interface SavedList {
  items: PrSummary[];
  syncedAt: string;
}

export interface SavedProjects {
  items: ProjectView[];
  issues: StartedIssue[];
  /** Projects they may want to add. Missing in what an older app kept. */
  suggestions?: ProjectRef[];
  /** When they were read, in milliseconds. */
  at: number;
}

export interface SavedNews {
  items: NewsItem[];
  /** How many are unread in all. */
  count: number;
}

export interface Saved {
  login?: string;
  author?: SavedList;
  reviewer?: SavedList;
  projects?: SavedProjects;
  /** The user's own, which only has what is public. */
  profile?: { value: Profile; at: number };
  news?: SavedNews;
}

/** Another number for another format. What an older or newer app wrote is ignored. */
const FORMAT = 1;
/** Secure storage on some phones refuses values over 2 KB. */
export const CHUNK = 1_900;
export const MAX_CHUNKS = 16;
const ROWS = 15;

type Row = [id: string, owner: string, repo: string, number: number, title: string, badges: string[], author: string, updatedAt: string, draft?: number];

const toRow = (pr: PrSummary): Row => [pr.id, pr.owner, pr.repo, pr.number, pr.title, pr.badges, pr.author ?? "", pr.updatedAt, ...(pr.draft ? ([1] as const) : ([] as const))];

const strings = (values: unknown[]): boolean => values.every((v) => typeof v === "string");
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const count = (value: unknown): value is number => Number.isInteger(value);

function fromRow(row: unknown, role: Role): PrSummary | null {
  const [id, owner, repo, number, title, badges, author, updatedAt, draft] = listOf(row) as Row;
  if (!strings([id, owner, repo, title, author, updatedAt, ...listOf(badges)]) || !count(number)) return null;
  const url = `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/pull/${number}`;
  return { id, owner, repo, number, title, url, badges: listOf(badges) as PrSummary["badges"], role, ...(author ? { author } : {}), updatedAt, ...(draft ? { draft: true } : {}) };
}

/** Plain ASCII, so that a character is a byte. */
const ascii = (json: string): string => json.replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

function write(user: string, saved: Saved, rows: number, profile: Saved["profile"]): string {
  const list = (l: SavedList | undefined) => l && { at: l.syncedAt, rows: l.items.slice(0, rows).map(toRow) };
  const { login, author, reviewer, projects, news } = saved;
  return ascii(JSON.stringify({
    format: FORMAT, user, login, author: list(author), reviewer: list(reviewer),
    projects: projects && {
      at: projects.at,
      items: projects.items.map((p) => [p.owner, p.repo, p.openPulls, p.openIssues]),
      issues: projects.issues.slice(0, rows).map((i) => [i.id, i.owner, i.repo, i.number, i.title]),
      suggestions: projects.suggestions?.slice(0, rows).map((p) => [p.owner, p.repo]),
    },
    profile,
    news: news && { count: news.count, items: news.items.slice(0, rows) },
  }));
}

/** The text to keep, without the profile or with fewer rows when it is very long. Empty when nothing fits. */
export function pack(user: string, saved: Saved): string {
  for (let rows = ROWS; rows > 0; rows -= 5) {
    for (const profile of [saved.profile, undefined]) {
      const text = write(user, saved, rows, profile);
      if (text.length <= CHUNK * MAX_CHUNKS) return text;
    }
  }
  return "";
}

/** In pieces that fit. Each says which writing it belongs to, so a half-finished one is noticed. */
export function split(text: string, stamp: string): string[] {
  const many = Math.ceil(text.length / CHUNK);
  return Array.from({ length: many }, (_, i) => `${stamp}/${many}|${text.slice(i * CHUNK, (i + 1) * CHUNK)}`);
}

const HEAD = /^([a-z\d]+\/(\d+))\|/;

/** How many pieces there are, by the first one. */
export const piecesIn = (first: string | null): number => Math.min(MAX_CHUNKS, Number(HEAD.exec(first ?? "")?.[2] ?? 0));

/** What was kept for this user. Empty for anything else: another user's, incomplete, damaged or from another version. */
export function unpack(pieces: readonly (string | null)[], user: string): Saved {
  const head = HEAD.exec(pieces[0] ?? "");
  if (!head || pieces.length !== Number(head[2]) || pieces.some((p) => !p?.startsWith(head[0]))) return {};
  let read: Record<string, unknown>;
  try {
    read = JSON.parse(pieces.map((p) => p!.slice(head[0].length)).join("")) as typeof read;
  } catch {
    return {};
  }
  if (read?.format !== FORMAT || read.user !== user) return {};

  const list = (role: Role): SavedList | undefined => {
    const { at, rows } = (read[role] ?? {}) as { at?: unknown; rows?: unknown };
    if (typeof at !== "string" || Number.isNaN(Date.parse(at))) return undefined;
    return { syncedAt: at, items: listOf(rows).map((row) => fromRow(row, role)).filter((pr) => pr !== null) };
  };
  const projects = (): SavedProjects | undefined => {
    const { at, items, issues, suggestions } = (read.projects ?? {}) as { at?: unknown; items?: unknown; issues?: unknown; suggestions?: unknown };
    if (!count(at)) return undefined;
    return {
      at,
      items: listOf(items).flatMap((p) => {
        const [owner, repo, openPulls, openIssues] = listOf(p) as [string, string, unknown, unknown];
        if (!strings([owner, repo])) return [];
        return [{ owner, repo, ...(count(openPulls) && count(openIssues) ? { openPulls, openIssues } : {}) }];
      }),
      issues: listOf(issues).flatMap((i) => {
        const [id, owner, repo, number, title] = listOf(i) as [string, string, string, unknown, string];
        return strings([id, owner, repo, title]) && count(number) ? [{ id, owner, repo, number, title }] : [];
      }),
      ...(Array.isArray(suggestions) ? {
        suggestions: suggestions.flatMap((p) => {
          const [owner, repo] = listOf(p) as [string, string];
          return strings([owner, repo]) ? [{ owner, repo }] : [];
        }),
      } : {}),
    };
  };
  const profile = (): Saved["profile"] => {
    const { value, at } = (read.profile ?? {}) as { value?: unknown; at?: unknown };
    const known = readProfile(value);
    return known && count(at) ? { value: known, at } : undefined;
  };
  const news = (): SavedNews | undefined => {
    const { count: unread, items } = (read.news ?? {}) as { count?: unknown; items?: unknown };
    if (!count(unread)) return undefined;
    return { count: unread, items: listOf(items).filter((item): item is NewsItem => strings(["id", "kind", "text", "prId", "at"].map((key) => (item as Record<string, unknown> | null)?.[key]))) };
  };
  const found: Saved = { author: list("author"), reviewer: list("reviewer"), projects: projects(), profile: profile(), news: news(), ...(typeof read.login === "string" ? { login: read.login } : {}) };
  return Object.fromEntries(Object.entries(found).filter(([, value]) => value !== undefined));
}
