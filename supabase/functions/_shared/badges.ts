// What a PR needs from its author or its reviewer. Pure functions over what GitHub reported.
import type { HeadRef } from "../../../packages/agents/src/index.ts";
import type { Check, PullComment, PullCommit, PullDetail } from "../../../packages/github/src/index.ts";

export type Badge = "needs_reply" | "ci_failing" | "conflict" | "bot_review" | "approved" | "ci_waiting" | "stale"
  | "review_requested" | "new_commits";

/** `author`: the user opened the PR. `reviewer`: someone else did, and the user's review matters. */
export type Role = "author" | "reviewer";

/** What is stored for a PR. No comment text. */
export interface PrFacts {
  headSha: string;
  needsReply: boolean;
  approved: boolean;
  /** A bot's request for changes is unanswered. Missing on rows stored before this existed. */
  botReview?: boolean;
  /** Only on PRs to review: the user was asked and has not reviewed since. */
  reviewRequested?: boolean;
  /** Only on PRs to review: the user reviewed, but not the latest commit. */
  newCommits?: boolean;
  /** Its author still works on it. Missing on rows stored before this existed. */
  draft?: boolean;
  conflict: boolean;
  /** GitHub had not finished working out mergeability. */
  mergeablePending: boolean;
  checks: Check["state"][];
  /** The pull request from afar when its checks were read, to skip reading them again while it looks the same. */
  seen?: { look: string; at: number };
  /** Where it goes and where it comes from, so that a page can start on what depends on that at once. */
  between?: { base: string; head: HeadRef };
  /** Why its checks failed, for the failures named in `of`. They stay as they are, so they are read once. */
  failure?: { of: string; says: FailureNote | null };
}

/** What is known about failed checks beyond their names. */
export interface FailureNote {
  /** What stopped them, when it was not the code. Follows "failed because". */
  outside?: string;
  /** GitHub doesn't show their logs to PRPocket. */
  hidden?: boolean;
  /** Where the only one stopped, when its log is hidden. */
  step?: string;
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
  return asked > Math.max(answered, lastCommitBy(login, commits));
}

/** When the author last pushed work, or -Infinity. */
function lastCommitBy(login: string, commits: PullCommit[]): number {
  let latest = -Infinity;
  for (const commit of commits) {
    // No login means an email GitHub can't match; on the author's branch that is the author.
    if (commit.author === null || same(commit.author, login) || commit.author === AGENT) {
      latest = Math.max(latest, Date.parse(commit.at));
    }
  }
  return latest;
}

/** Each reviewer's standing verdict. A later plain comment does not withdraw it. */
function verdicts(reviews: PullComment[]): Map<string, PullComment> {
  const latest = new Map<string, PullComment>();
  for (const r of [...reviews].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    if (r.reviewState === "APPROVED" || r.reviewState === "CHANGES_REQUESTED" || r.reviewState === "DISMISSED") {
      latest.set(r.author, r);
    }
  }
  return latest;
}

/**
 * A bot still asks for changes, and the user has not commented or committed since.
 * Comment-only bot reviews are left out: GitHub's REST API can't say which threads are resolved.
 */
export function botReview(login: string, comments: PullComment[], reviews: PullComment[], commits: PullCommit[]): boolean {
  let answered = lastCommitBy(login, commits);
  for (const c of comments) {
    if (same(c.author, login)) answered = Math.max(answered, Date.parse(c.at));
  }
  return [...verdicts(reviews).values()].some(
    (r) => r.isBot && r.reviewState === "CHANGES_REQUESTED" && Date.parse(r.at) > answered,
  );
}

/**
 * GitHub drops a request once it is answered, also when it was made to a team. It doesn't
 * say who is in a team, so `asked` tells whether the user was found to be.
 */
export function reviewRequested(login: string, pull: PullDetail, asked: boolean): boolean {
  return (pull.requestedReviewers ?? []).some((name) => same(name, login)) || (asked && !!pull.requestedTeams?.length);
}

/** Compares commits, not times: a commit can be older than the review and pushed after it. */
export function newCommits(login: string, headSha: string, reviews: PullComment[]): boolean {
  const mine = reviews.filter((r) => same(r.author, login));
  return mine.length > 0 && !mine.some((r) => r.commitId === headSha);
}

export interface Reviewer {
  login: string;
  isBot: boolean;
  state: "requested" | "approved" | "changes_requested" | "commented" | "dismissed";
}

/** Everyone who reviewed or was asked to, with where each stands now. The author is left out. */
export function reviewersFor(login: string, reviews: PullComment[], requested: string[]): Reviewer[] {
  const others = reviews.filter((r) => r.author && !same(r.author, login));
  const standing = verdicts(others);
  const found = new Map<string, Reviewer>();
  for (const r of others) {
    const state = (standing.get(r.author)?.reviewState ?? "COMMENTED").toLowerCase() as Reviewer["state"];
    found.set(r.author, { login: r.author, isBot: r.isBot, state });
  }
  // Asked again after reviewing means the new review is what counts.
  for (const name of requested) found.set(name, { login: name, isBot: name.endsWith("[bot]"), state: "requested" });
  return [...found.values()];
}

/** At least one approval stands, and no one is still asking for changes. */
export function isApproved(login: string, reviews: PullComment[]): boolean {
  const human = reviews.filter((r) => !r.isBot && !same(r.author, login));
  const states = [...verdicts(human).values()].map((r) => r.reviewState);
  return states.includes("APPROVED") && !states.includes("CHANGES_REQUESTED");
}

/** Most urgent first. `facts` is null until the PR's details have been read. */
export function badgesFor(facts: PrFacts | null, updatedAt: string, now: number, role: Role = "author"): Badge[] {
  const badges: Badge[] = [];
  const author = role === "author";
  if (author && facts?.needsReply) badges.push("needs_reply");
  if (!author && facts?.reviewRequested) badges.push("review_requested");
  if (!author && facts?.newCommits) badges.push("new_commits");
  if (facts?.checks.includes("failed")) badges.push("ci_failing");
  if (facts?.conflict) badges.push("conflict");
  if (author && facts?.botReview) badges.push("bot_review");
  if (facts?.approved) badges.push("approved");
  if (facts?.checks.includes("waiting_approval")) badges.push("ci_waiting");
  if (now - Date.parse(updatedAt) > STALE_DAYS * 86_400_000) badges.push("stale");
  return badges;
}
