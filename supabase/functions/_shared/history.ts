// Everything the AI did for one user, across pull requests and issues. It never asks GitHub:
// the app follows the few runs that are still working through GET /runs/:id.
import type { RunMode } from "../../../packages/agents/src/index.ts";
import { readReport } from "../../../packages/agents/src/report.ts";
import { ApiError } from "./errors.ts";
import { ACTIVE, type RunRow, type RunState, type RunView, viewOf } from "./runs.ts";

export interface HistoryStore {
  get(userId: string, id: string): Promise<RunRow | null>;
  /** Runs in an active state, newest first. */
  active(userId: string): Promise<RunRow[]>;
  /** Runs in any other state, newest first, that started before this time. */
  ended(userId: string, page: { before: string | null; mode: RunMode | null; limit: number }): Promise<RunRow[]>;
  since(userId: string, from: string): Promise<Pick<RunRow, "mode" | "state" | "stagedSha">[]>;
  /** Changes that say they follow this run. */
  followers(userId: string, id: string): Promise<RunRow[]>;
  /** What was said before this run in the same chat, oldest first. */
  earlier(userId: string, id: string, most: number): Promise<RunRow[]>;
  /** Deletes a run that is still in this state, and any mention of it in others. False when it was not. */
  remove(userId: string, id: string, state: RunState): Promise<boolean>;
}

/** A run in a list: enough to recognise it. GET /runs/:id has the rest. */
export interface RunLine extends Pick<RunView, "id" | "prId" | "mode" | "state" | "about" | "branch" | "follows" | "agent" | "team" | "createdAt"> {
  /** The start of what the user asked. */
  asked: string;
  /** The start of what came of it, as Markdown. */
  result?: string;
}

export interface RunHistory {
  /** Finished changes that were neither pushed nor discarded. On the first page only, like the next two. */
  waiting?: RunLine[];
  working?: RunLine[];
  /** The last 7 days. `changes` were made, whatever became of them. */
  week?: { changes: number; pushed: number; answers: number };
  /** The rest, newest first. */
  items: RunLine[];
  /** Send as `before` for the next page. */
  next?: string;
}

export const HISTORY_PAGE = 30;
/** Messages of a chat before the one on screen. */
export const MOST_EARLIER = 20;
const WEEK_MS = 7 * 86_400_000;
const MAX_LINE = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const FILTERS: Record<string, RunMode> = { changes: "change", questions: "ask" };

/** Without half of an emoji at the end. */
const start = (text: string): string => text.trim().slice(0, MAX_LINE).replace(/[\uD800-\uDBFF]$/, "");

function resultOf({ mode, note, reason }: RunRow): string {
  if (!note) return reason ?? "";
  if (mode === "ask") return note;
  const { summary, items } = readReport(note);
  return summary || (items[0]?.text ?? "");
}

export function lineOf(run: RunRow): RunLine {
  const { id, prId, mode, state, about, branch, follows, agent, team, createdAt } = viewOf(run);
  const result = start(resultOf(run));
  return { id, prId, mode, state, ...(about ? { about } : {}), ...(branch ? { branch } : {}), ...(follows ? { follows } : {}), ...(agent ? { agent } : {}), ...(team ? { team } : {}), asked: start(run.instruction), ...(result ? { result } : {}), createdAt };
}

export async function listRuns(deps: { store: HistoryStore; now: () => number }, userId: string, before: string | null, filter: string | null): Promise<RunHistory> {
  if (before !== null && !(TIME.test(before) && !Number.isNaN(Date.parse(before)))) throw new ApiError("invalid_request", "before is not valid");
  if (filter !== null && !Object.hasOwn(FILTERS, filter)) throw new ApiError("invalid_request", "filter must be changes or questions");
  const [rows, open, week] = await Promise.all([
    deps.store.ended(userId, { before, mode: filter === null ? null : FILTERS[filter], limit: HISTORY_PAGE + 1 }),
    before ? [] : deps.store.active(userId),
    before ? [] : deps.store.since(userId, new Date(deps.now() - WEEK_MS).toISOString()),
  ]);
  const items = rows.slice(0, HISTORY_PAGE).map(lineOf);
  const count = (is: (run: (typeof week)[number]) => boolean) => week.filter(is).length;
  return {
    ...(before ? {} : {
      waiting: open.filter((r) => r.state === "staged").map(lineOf),
      working: open.filter((r) => r.state !== "staged").map(lineOf),
      week: {
        changes: count((r) => r.mode === "change" && r.stagedSha !== null),
        pushed: count((r) => r.state === "confirmed"),
        answers: count((r) => r.state === "answered"),
      },
    }),
    items,
    ...(rows.length > HISTORY_PAGE ? { next: items[items.length - 1].createdAt } : {}),
  };
}

/** The messages before this one in its chat, oldest first. One that was deleted ends the chat there. */
export async function earlierRuns(store: HistoryStore, userId: string, id: string): Promise<{ items: RunLine[] }> {
  if (!UUID.test(id)) throw new ApiError("not_found", "no such run");
  return { items: (await store.earlier(userId, id, MOST_EARLIER)).map(lineOf) };
}

/** Whether something can still happen to it. A replaced change comes back when the one built on it is given up. */
export async function isOpen(store: Pick<HistoryStore, "followers">, userId: string, run: RunRow, depth = 0): Promise<boolean> {
  if (run.state !== "replaced") return run.state === "aside" || ACTIVE.includes(run.state);
  if (depth > 20) return true;
  for (const later of await store.followers(userId, run.id)) {
    if (await isOpen(store, userId, later, depth + 1)) return true;
  }
  return false;
}

/** Forgets a finished run. Nothing changes on GitHub. */
export async function deleteRun(store: HistoryStore, userId: string, id: string): Promise<void> {
  const run = UUID.test(id) ? await store.get(userId, id) : null;
  if (!run) throw new ApiError("not_found", "no such run");
  if (await isOpen(store, userId, run)) {
    throw new ApiError("run_active", run.state === "replaced"
      ? "A later change builds on this one. Push or discard that one first."
      : run.state === "staged" || run.state === "aside" ? "This change is still waiting for you. Push or discard it first." : "This is still being worked on. Discard it first.");
  }
  if (!(await store.remove(userId, id, run.state))) throw new ApiError("run_active", "This run just changed. Open it again.");
}
