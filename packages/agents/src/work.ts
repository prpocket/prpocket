import type { Stage } from "./stages.ts";

export interface Work {
  instruction: string;
  mode: "change" | "ask";
  /** About an issue or a ticket, not a pull request. */
  onIssue: boolean;
  /** Goes on from an earlier run. */
  follows: boolean;
  /** How many pictures went along. */
  pictures?: number;
}

// The app's own requests come first: their words are known. After that, only what is clear from the user's words.
const CHANGES: [RegExp, string][] = [
  [/resolve the (merge )?conflicts?|conflicts with the original project/i, "Resolving the conflicts"],
  [/\bchecks? below fail|^failing checks?:|\bfix\b.{0,30}\b(checks?|ci|build|pipeline)\b/i, "Fixing the failing checks"],
  [/\breview comments?\b|^fix what the review found/i, "Working on the review comments"],
  [/\b(add|write|create)\b.{0,30}\btests?\b/i, "Adding tests"],
  [/\bclean(ing)? up\b|remove leftovers/i, "Cleaning up"],
  [/\brefactor/i, "Refactoring the code"],
  [/\b(readme|documentation|docs)\b/i, "Updating the documentation"],
  [/\btranslat(e|ion)/i, "Updating the translations"],
];
const QUESTIONS: [RegExp, string][] = [
  [/^(give a second opinion|review the finished change)/i, "Reviewing the change"],
  [/^write the title and description/i, "Writing the pull request text"],
  [/^why do(es)? .*\b(checks?|build|ci|tests?)\b.*\bfail/i, "Looking into the failing checks"],
  [/^draft\b/i, "Writing a draft"],
  [/strict reviewer|what could go wrong/i, "Reviewing the change"],
  [/^explain (this pull request|my change|this change)|\b(this|the) (pr|pull request)\b/i, "Reading the pull request"],
];

/** The user's own words. What they attached comes after an empty line, and its words may say anything. */
function wordsOf(instruction: string): string {
  const [first = "", second = ""] = instruction.trim().split(/\n\s*\n/);
  return first === "Fix the following on this branch." ? second : first;
}

/** What Claude is doing for this request, in a few words. */
export function doingOf({ instruction, mode, onIssue, follows, pictures = 0 }: Work): string {
  const words = wordsOf(instruction);
  const known = (mode === "ask" ? QUESTIONS : CHANGES).find(([pattern]) => pattern.test(words))?.[1];
  if (known) return known;
  if (mode === "ask" && pictures > 0) return pictures === 1 ? "Looking at your picture" : "Looking at your pictures";
  if (mode === "ask") return onIssue ? "Reading the issue and the code" : "Reading the code";
  return follows ? "Continuing the change" : onIssue ? "Working on the issue" : "Making the change";
}

/** The stages of a run that still goes on, named after what was asked. */
export function nameStages(stages: readonly Stage[], work: Work, over: boolean): Stage[] {
  return stages.map((stage) => {
    if (stage.label === "Making the change") return { ...stage, label: doingOf(work) };
    if (stage.label !== "Checking the result") return stage;
    // Without a commit this step ends as failed. Claude may have had a good reason, and says so a moment later.
    const { startedAt } = stage;
    const shown: Stage = stage.state === "failed" && !over ? { label: stage.label, state: "running", ...(startedAt ? { startedAt } : {}) } : stage;
    return { ...shown, label: work.mode === "ask" ? "Bringing you the answer" : stage.label };
  });
}
