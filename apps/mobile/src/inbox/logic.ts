import type { Badge, PrCheck, PrSummary, RunView } from "./types.ts";

/** Most urgent first. */
const ORDER: Badge[] = ["needs_reply", "ci_failing", "conflict", "bot_review", "approved", "ci_waiting", "stale"];

export const BADGE_LABEL: Record<Badge, string> = {
  needs_reply: "Needs reply",
  ci_failing: "CI failing",
  conflict: "Merge conflict",
  bot_review: "Bot review",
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

export const CHECK_LABEL: Record<PrCheck["state"], string> = {
  failed: "Failed",
  waiting_approval: "Waiting for approval",
  running: "Running",
  passed: "Passed",
};

const CHECK_ORDER = Object.keys(CHECK_LABEL);

/** Failed first. Does not change the input. */
export const sortChecks = (checks: readonly PrCheck[]): PrCheck[] =>
  [...checks].sort((a, b) => CHECK_ORDER.indexOf(a.state) - CHECK_ORDER.indexOf(b.state));

/** GitHub Markdown as readable plain text: hidden comments, collapsed sections and HTML tags are dropped. */
export function plainText(markdown: string): string {
  let text = markdown.replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?(-->|$)/g, "");
  // Innermost first, because review bots nest collapsed sections.
  let before;
  do {
    before = text;
    text = text.replace(/<details[^>]*>(?:(?!<details)[\s\S])*?<\/details>/gi, "");
  } while (text !== before);
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function timeAgo(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (Number.isNaN(minutes)) return "";
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / (24 * 60))} d ago`;
}
