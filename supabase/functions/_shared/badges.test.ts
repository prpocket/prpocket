import { test } from "node:test";
import assert from "node:assert/strict";
import type { PullComment, PullDetail } from "../../../packages/github/src/index.ts";
import { badgesFor, botReview, isApproved, needsReply, newCommits, reviewersFor, reviewRequested, type PrFacts } from "./badges.ts";

const day = (n: number) => `2026-12-${String(n).padStart(2, "0")}T00:00:00Z`;
const say = (author: string, n: number, extra: Partial<PullComment> = {}): PullComment =>
  ({ id: `c${n}`, author, isBot: false, body: "text", url: "u", at: day(n), ...extra });

test("a maintainer's comment waits until the author replies", () => {
  assert.equal(needsReply("me", [], []), false);
  assert.equal(needsReply("me", [say("boss", 2)], []), true);
  assert.equal(needsReply("Me", [say("boss", 2), say("me", 3)], []), false);
  assert.equal(needsReply("me", [say("me", 1), say("boss", 2)], []), true);
});

test("a later commit answers, but only the author's or Claude's", () => {
  const asked = [say("boss", 2)];
  const commit = (author: string | null, n: number) => [{ sha: "a", author, at: day(n) }];
  assert.equal(needsReply("me", asked, commit("me", 3)), false);
  assert.equal(needsReply("me", asked, commit(null, 3)), false);
  assert.equal(needsReply("me", asked, commit("claude[bot]", 3)), false);
  assert.equal(needsReply("me", asked, commit("me", 1)), true);
  assert.equal(needsReply("me", asked, commit("boss", 3)), true);
});

test("bots, approvals and empty review wrappers ask for nothing", () => {
  assert.equal(needsReply("me", [say("ci[bot]", 2, { isBot: true })], []), false);
  assert.equal(needsReply("me", [say("boss", 2, { reviewState: "APPROVED" })], []), false);
  assert.equal(needsReply("me", [say("boss", 2, { reviewState: "COMMENTED", body: "" })], []), false);
  assert.equal(needsReply("me", [say("boss", 2, { reviewState: "CHANGES_REQUESTED", body: "" })], []), true);
  // A bot after the maintainer doesn't hide the maintainer.
  assert.equal(needsReply("me", [say("boss", 2), say("ci[bot]", 3, { isBot: true })], []), true);
});

test("approved means an approval stands and nobody still asks for changes", () => {
  const review = (author: string, n: number, reviewState: string) => say(author, n, { reviewState });
  assert.equal(isApproved("me", [review("a", 1, "APPROVED")]), true);
  assert.equal(isApproved("me", [review("a", 1, "APPROVED"), review("a", 2, "COMMENTED")]), true);
  assert.equal(isApproved("me", [review("a", 1, "APPROVED"), review("b", 2, "CHANGES_REQUESTED")]), false);
  assert.equal(isApproved("me", [review("a", 1, "CHANGES_REQUESTED"), review("a", 2, "APPROVED")]), true);
  assert.equal(isApproved("me", [review("a", 1, "APPROVED"), review("a", 2, "DISMISSED")]), false);
  assert.equal(isApproved("me", [review("me", 1, "APPROVED")]), false);
});

test("badges come most urgent first", () => {
  const now = Date.parse(day(20));
  const facts: PrFacts = {
    headSha: "s", needsReply: true, approved: true, conflict: true, mergeablePending: false,
    checks: ["passed", "waiting_approval", "failed", "running"],
  };
  assert.deepEqual(badgesFor(facts, day(1), now), ["needs_reply", "ci_failing", "conflict", "approved", "ci_waiting", "stale"]);
  assert.deepEqual(badgesFor(null, day(19), now), []);
  assert.deepEqual(badgesFor(null, day(6), now), []);
  assert.deepEqual(badgesFor(null, day(5), now), ["stale"]);
});

test("a reviewer sees what a review needs, not what the author owes", () => {
  const now = Date.parse(day(20));
  const facts: PrFacts = {
    headSha: "s", needsReply: true, botReview: true, reviewRequested: true, newCommits: true, approved: true, conflict: true,
    mergeablePending: false, checks: ["waiting_approval", "failed"],
  };
  assert.deepEqual(badgesFor(facts, day(1), now, "reviewer"), [
    "review_requested", "new_commits", "ci_failing", "conflict", "approved", "ci_waiting", "stale",
  ]);
  assert.deepEqual(badgesFor(facts, day(19), now), ["needs_reply", "ci_failing", "conflict", "bot_review", "approved", "ci_waiting"]);
});

test("a review is requested by name, or through a team the user is in", () => {
  const pull = (requestedReviewers: string[], requestedTeams: string[] = []) => ({ requestedReviewers, requestedTeams }) as PullDetail;
  assert.equal(reviewRequested("me", pull(["Me"]), false), true);
  assert.equal(reviewRequested("me", pull(["ann"]), true), false);
  assert.equal(reviewRequested("me", pull(["core"], ["core"]), true), true);
  assert.equal(reviewRequested("me", pull(["core"], ["core"]), false), false);
});

test("commits are new until the user reviewed the latest one", () => {
  const review = (author: string, n: number, commitId?: string) => say(author, n, { reviewState: "COMMENTED", commitId });
  assert.equal(newCommits("me", "b", []), false);
  assert.equal(newCommits("me", "b", [review("ann", 1, "a")]), false);
  assert.equal(newCommits("me", "b", [review("Me", 1, "a")]), true);
  assert.equal(newCommits("me", "b", [review("me", 1, "b"), review("me", 2, "a")]), false);
  assert.equal(newCommits("me", "b", [review("me", 1)]), true);
});

test("a bot's request for changes counts until the author answers it", () => {
  const rabbit = (n: number, reviewState: string) => say("rabbit[bot]", n, { isBot: true, reviewState });
  const check = (reviews: PullComment[], comments: PullComment[] = [], commitDay?: number) =>
    botReview("me", [...comments, ...reviews], reviews, commitDay ? [{ sha: "a", author: "me", at: day(commitDay) }] : []);
  assert.equal(check([rabbit(2, "CHANGES_REQUESTED")]), true);
  assert.equal(check([rabbit(2, "CHANGES_REQUESTED"), rabbit(3, "COMMENTED")]), true);
  assert.equal(check([rabbit(2, "CHANGES_REQUESTED"), rabbit(3, "APPROVED")]), false);
  assert.equal(check([rabbit(2, "CHANGES_REQUESTED")], [say("me", 3)]), false);
  assert.equal(check([rabbit(2, "CHANGES_REQUESTED")], [], 3), false);
  assert.equal(check([rabbit(4, "CHANGES_REQUESTED")], [], 3), true);
  assert.equal(check([rabbit(2, "COMMENTED")]), false);
  assert.equal(check([say("boss", 2, { reviewState: "CHANGES_REQUESTED" })]), false);
});

test("reviewers carry their standing verdict", () => {
  const review = (author: string, n: number, reviewState: string) => say(author, n, { reviewState });
  const list = reviewersFor("me", [review("a", 1, "APPROVED"), review("a", 2, "COMMENTED"), review("b", 3, "COMMENTED"), review("me", 4, "COMMENTED")], ["c"]);
  assert.deepEqual(list.map((r) => [r.login, r.state]), [["a", "approved"], ["b", "commented"], ["c", "requested"]]);
});
