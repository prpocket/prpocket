// What a PR needs from its author. Pure functions over what GitHub reported.
import type { Check, PullComment, PullCommit } from "../../../packages/github/src/index.ts";

export type Badge = "needs_reply" | "ci_failing" | "conflict" | "approved" | "ci_waiting" | "stale";

/** What is stored for a PR. No comment text. */
export interface PrFacts {
  headSha: string;
  needsReply: boolean;
  approved: boolean;
  conflict: boolean;
  /** GitHub had not finished working out mergeability. */
  mergeablePending: boolean;
  checks: Check["state"][];
}

export const STALE_DAYS = 14;
/** Claude's commits reach the PR only when the user confirms them, so they count as the user's. */
const AGENT = "claude[bot]";

const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/**
 * The latest comment that isn't from the user or a bot has no later reply or
 * commit from the user. An approval asks for nothing, so it is not counted.
 */
export function needsReply(login: string, comments: PullComment[], commits: PullCommit[]): boolean {
  let asked = -Infinity;
  let answered = -Infinity;
  for (const c of comments) {
    const at = Date.parse(c.at);
    if (same(c.author, login)) answered = Math.max(answered, at);
    else if (!c.isBot && c.reviewState !== "APPROVED") {
      // A review with no text says something only when it asks for changes.
      const silent = c.reviewState !== undefined && c.reviewState !== "CHANGES_REQUESTED" && !c.body.trim();
      if (!silent) asked = Math.max(asked, at);
    }
  }
  for (const commit of commits) {
    // No login means an email GitHub can't match; on the author's branch that is the author.
    if (commit.author === null || same(commit.author, login) || commit.author === AGENT) {
      answered = Math.max(answered, Date.parse(commit.at));
    }
  }
  return asked > answered;
}

/** At least one approval stands, and no one is still asking for changes. */
export function isApproved(login: string, reviews: PullComment[]): boolean {
  const latest = new Map<string, string>();
  for (const r of [...reviews].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    if (r.isBot || same(r.author, login)) continue;
    // A later plain comment does not withdraw a verdict.
    if (r.reviewState === "APPROVED" || r.reviewState === "CHANGES_REQUESTED" || r.reviewState === "DISMISSED") {
      latest.set(r.author, r.reviewState);
    }
  }
  const verdicts = [...latest.values()];
  return verdicts.includes("APPROVED") && !verdicts.includes("CHANGES_REQUESTED");
}

/** Most urgent first. `facts` is null until the PR's details have been read. */
export function badgesFor(facts: PrFacts | null, updatedAt: string, now: number): Badge[] {
  const badges: Badge[] = [];
  if (facts?.needsReply) badges.push("needs_reply");
  if (facts?.checks.includes("failed")) badges.push("ci_failing");
  if (facts?.conflict) badges.push("conflict");
  if (facts?.approved) badges.push("approved");
  if (facts?.checks.includes("waiting_approval")) badges.push("ci_waiting");
  if (now - Date.parse(updatedAt) > STALE_DAYS * 86_400_000) badges.push("stale");
  return badges;
}
