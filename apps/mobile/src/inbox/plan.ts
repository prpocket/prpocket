// What to start with, over all of the user's pull requests. `nextStep` then says what one of them needs.
import { isWorking } from "./history.ts";
import { countForYou, sortInbox } from "./logic.ts";
import type { PrSummary } from "./types.ts";

const isStaged = (pr: PrSummary): boolean => pr.activeRun?.state === "staged";
export const hasClaude = (pr: PrSummary): boolean => pr.activeRun !== undefined && isWorking(pr.activeRun.state);

/** The user's own that need them, in the order to do them. A finished change goes first: it is the quickest to end. */
export function planOf(items: readonly PrSummary[]): PrSummary[] {
  const mine = sortInbox(items.filter((pr) => countForYou([pr], "author") > 0 && !hasClaude(pr)));
  return [...mine.filter(isStaged), ...mine.filter((pr) => !isStaged(pr))];
}

/** Known from the list alone, before the pull request is read. */
export function inShort(pr: PrSummary): string {
  if (isStaged(pr)) return "Read Claude's change";
  const has = (badge: PrSummary["badges"][number]) => pr.badges.includes(badge);
  return has("conflict") ? "Resolve the merge conflict" : has("needs_reply") ? "Answer the maintainer" : has("ci_failing") ? "Fix the failing checks" : "Go through the bot review";
}
