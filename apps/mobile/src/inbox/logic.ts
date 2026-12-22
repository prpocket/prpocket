import type { Badge, PrSummary, RunView } from "./types.ts";

/** Most urgent first. */
const ORDER: Badge[] = ["needs_reply", "ci_failing", "conflict", "approved", "ci_waiting", "stale"];

export const BADGE_LABEL: Record<Badge, string> = {
  needs_reply: "Needs reply",
  ci_failing: "CI failing",
  conflict: "Merge conflict",
  approved: "Approved",
  ci_waiting: "CI waiting",
  stale: "Stale",
};

export const RUN_LABEL: Record<RunView["state"], string> = {
  queued: "Claude: queued",
  running: "Claude: working",
  staged: "Claude: change ready to review",
  confirmed: "Claude: change confirmed",
  failed: "Claude: run failed",
  unknown: "Claude: status unknown",
};

/** Badges this version of the app knows. A newer backend may send more. */
export const knownBadges = (badges: readonly Badge[]): Badge[] => badges.filter((b) => ORDER.includes(b));

const urgency = (pr: PrSummary): number => Math.min(ORDER.length, ...knownBadges(pr.badges).map((b) => ORDER.indexOf(b)));

/** By most urgent badge, then most recently updated. Does not change the input. */
export const sortInbox = (items: readonly PrSummary[]): PrSummary[] =>
  [...items].sort((a, b) => urgency(a) - urgency(b) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

/** Adds a page, letting newer copies replace older ones. */
export function mergePage(items: readonly PrSummary[], page: readonly PrSummary[]): PrSummary[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const item of page) byId.set(item.id, item);
  return [...byId.values()];
}

export function timeAgo(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (Number.isNaN(minutes)) return "";
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / (24 * 60))} d ago`;
}
