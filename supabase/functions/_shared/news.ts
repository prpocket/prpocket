// The user's inbox: writes down what is new, once, wherever it is found. Storage is injected, so it is testable offline.
import type { AgentId } from "../../../packages/agents/src/agents.ts";
import type { RunAbout } from "./about.ts";
import type { Badge } from "./badges.ts";
import type { PrRow } from "./inbox.ts";
import { newBadges, type Outcome, outcomeOf, wanted } from "./push.ts";
import type { RunView } from "./runs.ts";

/** A team only has news when it needs its user. */
export type TeamNews = "team_plan" | "team_done" | "team_stuck";
export type NewsKind = Badge | Outcome | TeamNews;

export interface NewsEntry {
  /** The same for the same event, whoever finds it. */
  key: string;
  kind: NewsKind;
  /** A pull request, or the issue a run was about. */
  prId: string;
  runId: string | null;
  /** Only on a team's. `runId` is then its newest run. */
  teamId?: string | null;
  agent: AgentId | null;
  about: RunAbout | null;
  at: string;
}

export interface NewsRow extends Omit<NewsEntry, "key"> {
  id: string;
  read: boolean;
  /** Whether the app has a page for it. A pull request that closed has none. */
  open: boolean;
}

/** Some news, by what it is about. `prId` leaves out runs. `until` is everything up to then. */
export type Which = { ids: string[] } | { prId: string } | { runId: string } | { teamId: string } | { until: string };
export type As = "read" | "unread" | "done";

export interface NewsStore {
  /** Leaves out those whose key the user already has. */
  add(userId: string, entries: NewsEntry[]): Promise<void>;
  /** Newest first, starting after the cursor. `unread` counts all that are, not only this page. */
  page(userId: string, before: { at: string; id: string } | null, onlyUnread: boolean, limit: number): Promise<{ rows: NewsRow[]; unread: number }>;
  mark(userId: string, which: Which, as: As, at: string): Promise<void>;
}

/** These move the pull request's own time, so it tells when they happened. */
const TIMED: Badge[] = ["needs_reply", "review_requested", "new_commits", "approved"];

/**
 * What the user's inbox says of a pull request after it was read. A muted one has no news.
 * What they turned off for notifications is here all the same: this doesn't disturb them.
 */
export function prNews(old: PrRow | undefined, row: PrRow, reviewsAt: string | null, now: number): NewsEntry[] {
  const { owner, repo, number, title } = row;
  const updated = Date.parse(row.updatedAt);
  return newBadges(old, row, reviewsAt, now)
    .filter(({ badge, seenAt }) => wanted(null, row, badge, seenAt))
    .map(({ badge, seenAt }) => ({
      // Whoever compares with the same earlier reading finds the same event.
      key: `${badge}:${row.id}:${Date.parse(old?.checkedAt ?? "") || 0}`,
      kind: badge,
      prId: row.id,
      runId: null,
      agent: null,
      about: { kind: "pr", owner, repo, number, title },
      at: new Date(TIMED.includes(badge) && updated > seenAt && updated < now ? updated : now).toISOString(),
    }));
}

/** The inbox is an extra: a pull request is still saved, and a run still settled, when it can't be written to. */
async function add(store: NewsStore, userId: string, entries: NewsEntry[]): Promise<void> {
  if (entries.length === 0) return;
  try {
    await store.add(userId, entries);
  } catch (error) {
    console.error("could not save news:", error instanceof Error ? error.message : error);
  }
}

/** Call it before the new facts are saved: from then on they are not new. */
export async function notePr(store: NewsStore | undefined, userId: string, old: PrRow | undefined, row: PrRow, reviewsAt: string | null, now: number): Promise<void> {
  if (store) await add(store, userId, prNews(old, row, reviewsAt, now));
}

/** For a team that just changed to where it needs its user. */
export async function noteTeam(store: NewsStore | undefined, userId: string, team: { id: string; prId: string; about: RunAbout; version: number; runId: string | null }, kind: TeamNews, now: number): Promise<void> {
  if (!store) return;
  await add(store, userId, [
    { key: `team:${team.id}:${team.version}`, kind, prId: team.prId, runId: team.runId, teamId: team.id, agent: null, about: team.about, at: new Date(now).toISOString() },
  ]);
}

/** For a run that was being worked on until now. It ends only once. */
export async function noteRun(store: NewsStore | undefined, userId: string, run: RunView, now: number): Promise<void> {
  const kind = outcomeOf(run);
  // A team has news of its own.
  if (!store || !kind || run.team) return;
  await add(store, userId, [
    { key: `run:${run.id}`, kind, prId: run.prId, runId: run.id, agent: run.agent ?? null, about: run.about ?? null, at: new Date(now).toISOString() },
  ]);
}
