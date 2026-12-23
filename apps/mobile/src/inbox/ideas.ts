// Things worth asking Claude, offered until the user writes something. Picking one only fills in the words.
import { type Attachment, attachChecks, fitting } from "./logic.ts";
import { FIX_CHECKS, FIX_REVIEW } from "./next.ts";
import { attachConversation, type Conversation } from "./review.ts";
import type { IssueView, PrDetail, RunMode } from "./types.ts";

export interface Idea {
  label: string;
  /** Set where ideas of both kinds stand next to each other. */
  mode?: RunMode;
  words: string;
  attach: Attachment[];
}

const idea = (label: string, words: string, attach: Attachment[] = []): Idea => ({ label, words, attach: fitting(words, attach) });

/** `open`: the conversations that still wait for something. */
export function prIdeas(pr: Pick<PrDetail, "role" | "checks">, open: readonly Conversation[], mode: RunMode): Idea[] {
  const checks = attachChecks(pr.checks);
  const talks = open.flatMap((c) => attachConversation(c) ?? []);
  if (pr.role === "reviewer") {
    return [
      idea("What could go wrong?", "What could go wrong with this change? Look for bugs, missed cases, and anything it breaks elsewhere. Name the files and lines."),
      idea("Is it tested?", "Which parts of this change are not covered by a test? Say which test would matter most."),
      idea("Does it do what it says?", "Does the code do what the description says, and nothing else? List every difference."),
      idea("Draft my review", "Draft a friendly review I could post: what is good, then what should change, each with its file and line. Keep it short, and don't say whether to approve."),
    ];
  }
  if (mode === "change") {
    return [
      ...(checks ? [idea("Fix the checks", FIX_CHECKS, [checks])] : []),
      ...(talks.length > 0 ? [idea("Do what reviewers asked", FIX_REVIEW, talks)] : []),
      idea("Add tests", "Add tests for what this pull request changes, in the style of the project's other tests. Change nothing else, and run them."),
      idea("Clean up", "Look through what this pull request changes. Remove leftovers such as debug output, unused code and unrelated edits. Don't change what it does."),
    ];
  }
  return [
    ...(checks ? [idea("Why do the checks fail?", "Why do the checks below fail? Say whether this branch caused it, and what would fix it.", [checks])] : []),
    ...(talks.length > 0 ? [idea("Draft my answers", "Draft a short, friendly answer to each of the review comments below. Check each one against the code first, and say so if a comment is mistaken.", talks)] : []),
    idea("What would a reviewer say?", "Read this change as a strict reviewer would. What would they ask to have changed before merging it? List only real problems, the worst first."),
    idea("Explain my change", "Explain in a few plain sentences what this pull request changes and why, so I can use it as the description."),
  ];
}

const both = (ideas: (mode: RunMode) => Idea[], modes: RunMode[]): Idea[] => modes.flatMap((mode) => ideas(mode).map((one) => ({ ...one, mode })));

/** Ideas of both kinds. `canChange` is false while a change can't start. */
export const allPrIdeas = (pr: Parameters<typeof prIdeas>[0], open: readonly Conversation[], canChange = true): Idea[] =>
  both((mode) => prIdeas(pr, open, mode), pr.role === "reviewer" || !canChange ? ["ask"] : ["change", "ask"]);
export const allIssueIdeas = (issue: Parameters<typeof issueIdeas>[0], canChange = true): Idea[] =>
  both((mode) => (mode === "change" ? [idea("Solve it", `Solve this. ${SOLVE}`), ...issueIdeas(issue, mode)] : issueIdeas(issue, mode)), canChange ? ["change", "ask"] : ["ask"]);
const SOLVE = "Find the cause first, make the smallest change that fixes it, and add a test in the style of the project's other tests.";

export function issueIdeas(issue: Pick<IssueView, "canTriage">, mode: RunMode): Idea[] {
  if (mode === "change") return [idea("Show it with a test first", "First add a test that fails because of this problem, then fix the problem so that the test passes.")];
  return [
    idea("Where in the code?", "Which files and functions is this about? Name them with their lines, and say in what order to read them."),
    idea("How would you solve it?", "How would you solve this? Describe the smallest change that works, what could go wrong, and how hard it is for a newcomer."),
    ...(issue.canTriage
      ? [
          idea("What is missing?", "Can this be worked on as it is written? Check it against the code, and list what the author still has to tell us."),
          idea("Draft an answer", "Draft a short, friendly answer to the person who wrote this. Check the code first: say whether it is a bug or works as intended, and what happens next."),
        ]
      : [idea("Is it still there?", "Does this problem still exist in the current code? Show the lines that prove it, or the change that fixed it.")]),
  ];
}
