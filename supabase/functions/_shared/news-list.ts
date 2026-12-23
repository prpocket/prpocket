// Reading the user's inbox and tidying it up. Storage is injected, so it is testable offline.
import type { AgentId } from "../../../packages/agents/src/agents.ts";
import type { RunAbout } from "./about.ts";
import { ApiError } from "./errors.ts";
import { decodeCursor, encodeCursor } from "./inbox.ts";
import type { As, NewsKind, NewsRow, NewsStore, Which } from "./news.ts";
import { newsTitle } from "./push.ts";

export interface NewsItem {
  id: string;
  kind: NewsKind;
  /** One line that says what happened, in the words of the notification. */
  text: string;
  prId: string;
  runId?: string;
  teamId?: string;
  agent?: AgentId;
  about?: RunAbout;
  at: string;
  read: boolean;
  open: boolean;
}

export const NEWS_PAGE = 30;
const MAX_IDS = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MARKS: As[] = ["read", "unread", "done"];

const itemOf = ({ id, kind, prId, runId, teamId, agent, about, at, read, open }: NewsRow): NewsItem => ({
  id, kind, text: newsTitle(kind, agent ?? "claude"), prId, at: new Date(at).toISOString(), read, open,
  ...(runId ? { runId } : {}), ...(teamId ? { teamId } : {}), ...(agent ? { agent } : {}), ...(about ? { about } : {}),
});

export async function listNews(store: NewsStore, userId: string, before: string | null, filter: string | null): Promise<{ items: NewsItem[]; unread: number; next?: string }> {
  if (filter !== null && filter !== "unread") throw new ApiError("invalid_request", "filter is not valid");
  const from = before ? decodeCursor(before) : null;
  const { rows, unread } = await store.page(userId, from && { at: from.updatedAt, id: from.id }, filter === "unread", NEWS_PAGE + 1);
  const page = rows.slice(0, NEWS_PAGE);
  const last = page[page.length - 1];
  return { items: page.map(itemOf), unread, ...(rows.length > NEWS_PAGE ? { next: encodeCursor({ updatedAt: last.at, id: last.id }) } : {}) };
}

/** Exactly one way to say which. The values go into a database filter. */
function whichOf({ ids, prId, runId, teamId, until }: Record<string, unknown>): Which | null {
  if ([ids, prId, runId, teamId, until].filter((v) => v !== undefined).length !== 1) return null;
  const isId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
  if (Array.isArray(ids)) return ids.length > 0 && ids.length <= MAX_IDS && ids.every(isId) ? { ids } : null;
  if (isId(prId)) return { prId };
  if (isId(runId)) return { runId };
  if (isId(teamId)) return { teamId };
  const time = typeof until === "string" ? Date.parse(until) : NaN;
  return Number.isNaN(time) ? null : { until: new Date(time).toISOString() };
}

export async function markNews(store: NewsStore, userId: string, body: unknown, now: number): Promise<void> {
  const asked = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const which = whichOf(asked);
  const as = MARKS.find((mark) => mark === asked.as);
  if (!which || !as) throw new ApiError("invalid_request", "say which news with ids, prId, runId, teamId or until, and as: read, unread or done");
  await store.mark(userId, which, as, new Date(now).toISOString());
}
