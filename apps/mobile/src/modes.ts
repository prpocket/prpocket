// The two ways of using the app: working on projects, and looking after them. One person can do both.
import type { Work } from "./inbox/auto.ts";
import { countForYou } from "./inbox/logic.ts";
import type { PrSummary, ProjectRef, Role } from "./inbox/types.ts";

export type Mode = "contributing" | "maintaining";

interface About {
  title: string;
  /** Whose pull requests the first tab lists, and what it is called. */
  role: Role;
  list: string;
  /** What the user says of themselves. */
  says: string;
  means: string;
}

export const MODES: Record<Mode, About> = {
  contributing: {
    title: "Contributing", role: "author", list: "My PRs", says: "I open pull requests",
    means: "Your own pull requests come first, and a project opens with what you could work on.",
  },
  maintaining: {
    title: "Maintaining", role: "reviewer", list: "To review", says: "I look after projects",
    means: "What waits for your review comes first, and a project opens with its pull requests.",
  },
};

export const MODE_LIST = Object.keys(MODES) as Mode[];

export const otherMode = (mode: Mode): Mode => (mode === "contributing" ? "maintaining" : "contributing");

/** What the phone remembered, or null when nothing was chosen yet. */
export const readMode = (stored: string | null): Mode | null => MODE_LIST.find((m) => m === stored) ?? null;

/** Where somebody starts who never chose. Null until both lists are known. */
export function firstMode(mine: readonly PrSummary[] | null, reviews: readonly PrSummary[] | null): Mode | null {
  if (!mine || !reviews) return null;
  return mine.length === 0 && countForYou(reviews, "reviewer") > 0 ? "maintaining" : "contributing";
}

/** What waits in a mode, in words, or null when nothing does. */
export function waitingText(mode: Mode, count: number): string | null {
  if (count === 0) return null;
  const one = count === 1;
  return mode === "maintaining"
    ? `${count} pull ${one ? "request waits" : "requests wait"} for your review.`
    : `${count} of your pull requests ${one ? "needs" : "need"} something from you.`;
}

/** Each project with how many of its pull requests wait for the user's review, the most first. */
export function byWaiting<P extends ProjectRef>(projects: readonly P[], reviews: readonly PrSummary[]): { project: P; waiting: number }[] {
  const nameOf = ({ owner, repo }: ProjectRef) => `${owner}/${repo}`.toLowerCase();
  return projects
    .map((project) => ({ project, waiting: countForYou(reviews.filter((pr) => nameOf(pr) === nameOf(project)), "reviewer") }))
    .sort((a, b) => b.waiting - a.waiting);
}

/** The part of a project that shows first. */
export const firstPart = (mode: Mode, totalIssues: number, hasJira: boolean): "pulls" | "issues" =>
  mode === "contributing" && (totalIssues > 0 || hasJira) ? "issues" : "pulls";

/** What the AI can be asked about, in the order that fits the mode. */
export const worksFor = (mode: Mode, works: readonly Work[]): Work[] =>
  mode === "contributing" ? [...works] : [...works].sort((a, b) => Number(b.kind === "review") - Number(a.kind === "review"));

/** Whether the AI tab goes on with this by itself. The other mode's pull requests can still be chosen. */
export const fitsMode = (mode: Mode, work: Pick<Work, "kind">): boolean => work.kind !== (mode === "contributing" ? "review" : "mine");
