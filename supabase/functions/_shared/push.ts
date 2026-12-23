// What deserves a notification, and sending it through Expo. No Deno and no
// Supabase here, so it is testable offline.
import { type AgentId, AGENTS } from "../../../packages/agents/src/agents.ts";
import { type Badge, badgesFor } from "./badges.ts";
import type { PrRow } from "./inbox.ts";
import type { Choices, Kind } from "./notify.ts";
import type { TeamNews } from "./news.ts";
import type { RunView } from "./runs.ts";
import type { TeamLine } from "./team-work.ts";

/** How a run ended, as the user's inbox names it. */
export type Outcome = "change_ready" | "answered" | "no_change" | "no_answer";
export type NoticeKind = Badge | "run" | "team" | "several" | "signed_out" | "welcome";

/** Shown on a lock screen, so it never quotes a comment or what the AI said. */
export interface Notice {
  title: string;
  body: string;
  data: { kind: NoticeKind; prId?: string; runId?: string; teamId?: string };
}

const TEAM_TITLES: Record<TeamNews, string> = {
  team_plan: "Your team has a plan for you to read",
  team_done: "Your team is done",
  team_stuck: "Your team can't go on without you",
};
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

/** Whether the user wants to hear this, and already did at `seenAt`, when it was not so yet. Without choices, only muting counts. */
export function wanted(choices: Choices | null, row: PrRow, badge: Badge, seenAt: number): boolean {
  const kind = KIND_OF[badge];
  if (!kind || row.muted || (choices && !choices[kind].on)) return false;
  const from = Math.max(choices?.[kind].since ?? 0, unmutedAt(row));
  return from === 0 || seenAt >= from;
}

/**
 * What a PR needs that it didn't need before, most urgent first, and when it was last seen without it.
 * `reviewsAt`: when the list of PRs to review was last read.
 */
export function newBadges(old: PrRow | undefined, row: PrRow, reviewsAt: string | null, now: number): { badge: Badge; seenAt: number }[] {
  if (!row.facts) return [];
  let had: Badge[];
  let seenAt = Date.parse(old?.checkedAt ?? "");
  if (old?.facts && old.role === row.role) had = badgesFor(old.facts, old.updatedAt, now, old.role);
  // A PR seen for the first time is news only when it asks for a review.
  else if (!old && row.role === "reviewer" && reviewsAt) {
    had = badgesFor({ ...row.facts, reviewRequested: false }, row.updatedAt, now, row.role);
    seenAt = Date.parse(reviewsAt);
  } else return [];
  // On someone else's PR, only what is asked of the user matters.
  const matters = (b: Badge) => b in KIND_OF && (row.role !== "reviewer" || b === "review_requested" || b === "new_commits");
  const late = (b: Badge) => (b === "conflict" && old?.facts?.mergeablePending ? PENDING_MS : 0);
  return badgesFor(row.facts, row.updatedAt, now, row.role).filter((b) => matters(b) && !had.includes(b)).map((badge) => ({ badge, seenAt: seenAt - late(badge) }));
}

/** One notice for each PR that needs something it didn't need before. */
export function prNotices(before: PrRow[], after: PrRow[], reviewsAt: string | null, now: number, choices: Choices): Notice[] {
  const known = new Map(before.map((r) => [r.id, r]));
  const notices: Notice[] = [];
  for (const row of after) {
    const found = newBadges(known.get(row.id), row, reviewsAt, now).find(({ badge, seenAt }) => wanted(choices, row, badge, seenAt));
    if (found) notices.push({ title: newsTitle(found.badge), body: nameOf(row), data: { kind: found.badge, prId: row.id } });
  }
  if (notices.length <= MAX_NOTICES) return notices;
  return [{ title: `${notices.length} pull requests have news`, body: "Open PRPocket to see what each one needs.", data: { kind: "several" } }];
}

/** What came of a run, or null while it still goes on. */
export const outcomeOf = ({ state, mode }: Pick<RunView, "state" | "mode">): Outcome | null =>
  state === "staged" ? "change_ready"
  : state === "answered" ? "answered"
  : state === "failed" ? (mode === "ask" ? "no_answer" : "no_change")
  : null;

/** What happened, in one line. The same words in a notification and in the user's inbox. */
export function newsTitle(kind: Badge | Outcome | TeamNews, agent: AgentId = "claude"): string {
  if (Object.hasOwn(TEAM_TITLES, kind)) return TEAM_TITLES[kind as TeamNews];
  const { name } = AGENTS[agent];
  if (kind === "change_ready") return `${name}'s change is ready to read`;
  if (kind === "answered") return `${name} answered your question`;
  if (kind === "no_answer") return `${name} could not answer`;
  if (kind === "no_change") return `${name} made no change`;
  return TITLES[kind as Badge] ?? "Something changed";
}

/** A team that needs its user. */
export function teamNotice(team: Pick<TeamLine, "id" | "prId" | "about">, news: TeamNews): Notice {
  const { repo, number, ticket, title } = team.about;
  const name = ticket ?? (number ? `${repo} #${number}` : repo);
  return { title: TEAM_TITLES[news], body: title ? `${name}: ${cut(title, 110)}` : name, data: { kind: "team", prId: team.prId, teamId: team.id } };
}

/** A run that just ended, or null while it still goes on. A team tells of its own runs. */
export function runNotice(run: RunView, pr: PrRow | null): Notice | null {
  const outcome = outcomeOf(run);
  if (outcome === null || run.team) return null;
  return { title: newsTitle(outcome, run.agent), body: pr ? nameOf(pr) : run.issue ?? "Open the run to read more.", data: { kind: "run", prId: run.prId, runId: run.id } };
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
