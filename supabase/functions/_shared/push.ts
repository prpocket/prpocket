// What deserves a notification, and sending it through Expo. No Deno and no
// Supabase here, so it is testable offline.
import { AGENTS } from "../../../packages/agents/src/agents.ts";
import { type Badge, badgesFor } from "./badges.ts";
import type { PrRow } from "./inbox.ts";
import type { Choices, Kind } from "./notify.ts";
import type { RunView } from "./runs.ts";

export type NoticeKind = Badge | "run" | "several" | "signed_out" | "welcome";

/** Shown on a lock screen, so it never quotes a comment or what the AI said. */
export interface Notice {
  title: string;
  body: string;
  data: { kind: NoticeKind; prId?: string; runId?: string };
}

const TITLES: Partial<Record<Badge, string>> = {
  needs_reply: "A maintainer is waiting for you",
  review_requested: "Your review was requested",
  new_commits: "New commits since your review",
  ci_failing: "A check failed",
  conflict: "Merge conflict",
  approved: "Approved",
};
/** The user's choice that decides about each. */
const KIND_OF: Partial<Record<Badge, Kind>> = {
  needs_reply: "comments",
  review_requested: "reviews",
  new_commits: "reviews",
  ci_failing: "checks",
  conflict: "conflicts",
  approved: "approvals",
};
/** GitHub works out a conflict only after it was asked, so the first answer can be about something this much older. */
const PENDING_MS = 10 * 60_000;
/** More than this at once becomes one notification. */
const MAX_NOTICES = 3;

const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
const nameOf = (pr: Pick<PrRow, "repo" | "number" | "title">): string => `${pr.repo} #${pr.number}: ${cut(pr.title, 110)}`;

const unmutedAt = (row: PrRow): number => (row.unmutedAt ? Date.parse(row.unmutedAt) : 0);

/** Whether a PR was last read before the user turned something on again. Until it is read once more, its news could be older than that. */
export const readTooEarly = (choices: Choices, row: PrRow): boolean =>
  Date.parse(row.checkedAt ?? "") < Math.max(unmutedAt(row), ...Object.values(choices).map((c) => c.since));

/** Whether the user wants to hear this, and already did at `seenAt`, when it was not so yet. */
function wanted(choices: Choices, row: PrRow, badge: Badge, seenAt: number): boolean {
  const kind = KIND_OF[badge];
  if (!kind || !choices[kind].on || row.muted) return false;
  const from = Math.max(choices[kind].since, unmutedAt(row));
  return from === 0 || seenAt >= from;
}

/** One notice for each PR that needs something it didn't need before. `reviewsAt`: when that list was last read. */
export function prNotices(before: PrRow[], after: PrRow[], reviewsAt: string | null, now: number, choices: Choices): Notice[] {
  const known = new Map(before.map((r) => [r.id, r]));
  const notices: Notice[] = [];
  for (const row of after) {
    if (!row.facts) continue;
    const old = known.get(row.id);
    let had: Badge[];
    let seenAt = Date.parse(old?.checkedAt ?? "");
    if (old?.facts && old.role === row.role) had = badgesFor(old.facts, old.updatedAt, now, old.role);
    // A PR seen for the first time is news only when it asks for a review.
    else if (!old && row.role === "reviewer" && reviewsAt) {
      had = badgesFor({ ...row.facts, reviewRequested: false }, row.updatedAt, now, row.role);
      seenAt = Date.parse(reviewsAt);
    } else continue;
    const late = (b: Badge) => (b === "conflict" && old?.facts?.mergeablePending ? PENDING_MS : 0);
    const badge = badgesFor(row.facts, row.updatedAt, now, row.role).find((b) => !had.includes(b) && wanted(choices, row, b, seenAt - late(b)));
    // On someone else's PR, only what is asked of the user matters.
    if (!badge || (row.role === "reviewer" && badge !== "review_requested" && badge !== "new_commits")) continue;
    notices.push({ title: TITLES[badge]!, body: nameOf(row), data: { kind: badge, prId: row.id } });
  }
  if (notices.length <= MAX_NOTICES) return notices;
  return [{ title: `${notices.length} pull requests have news`, body: "Open PRPocket to see what each one needs.", data: { kind: "several" } }];
}

/** A run that just ended, or null while it still goes on. */
export function runNotice(run: RunView, pr: PrRow | null): Notice | null {
  const { name } = AGENTS[run.agent ?? "claude"];
  const title =
    run.state === "staged" ? `${name}'s change is ready to read`
    : run.state === "answered" ? `${name} answered your question`
    : run.state === "failed" ? (run.mode === "ask" ? `${name} could not answer` : `${name} made no change`)
    : null;
  if (title === null) return null;
  return { title, body: pr ? nameOf(pr) : run.issue ?? "Open the run to read more.", data: { kind: "run", prId: run.prId, runId: run.id } };
}

export const SIGNED_OUT: Notice = { title: "Sign in to GitHub again", body: "PRPocket can't look at your pull requests until you do.", data: { kind: "signed_out" } };
export const WELCOME: Notice = { title: "Notifications are on", body: "You'll hear when a pull request needs you or your AI finishes.", data: { kind: "welcome" } };

export const isPushToken = (token: unknown): token is string => typeof token === "string" && /^Expo(nent)?PushToken\[[\w-]{10,100}\]$/.test(token);

const EXPO_URL = "https://exp.host/--/api/v2/push/send";
const BATCH = 100;

export interface SendResult {
  sent: number;
  /** Phones that no longer accept notifications. */
  gone: string[];
}

/** Sends every notice to every phone. A failure is logged, not thrown: the next change is another chance. */
export async function sendNotices(fetcher: typeof fetch, tokens: string[], notices: Notice[]): Promise<SendResult> {
  const messages = tokens.flatMap((to) => notices.map((n) => ({ to, sound: "default", ...n })));
  const result: SendResult = { sent: 0, gone: [] };
  for (let i = 0; i < messages.length; i += BATCH) {
    const batch = messages.slice(i, i + BATCH);
    try {
      const response = await fetcher(EXPO_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(batch),
        signal: AbortSignal.timeout(10_000),
      });
      const { data } = (await response.json()) as { data?: { status: string; details?: { error?: string } }[] };
      if (!response.ok || !Array.isArray(data)) throw new Error(`Expo answered ${response.status}`);
      data.forEach((ticket, n) => {
        if (ticket.status === "ok") result.sent++;
        else if (ticket.details?.error === "DeviceNotRegistered") result.gone.push(batch[n].to);
        else console.error("notification refused:", ticket.details?.error ?? "no reason");
      });
    } catch (error) {
      console.error("could not send notifications:", error instanceof Error ? error.message : error);
    }
  }
  result.gone = [...new Set(result.gone)];
  return result;
}
