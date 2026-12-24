// What a maintainer sees of a project: its open pull requests by whose turn it is.
import { itemKey } from "./known.ts";
import type { Board, BoardIssue, BoardPull, IssueFilter, IssuePage, ProjectRef, Stage } from "./types.ts";

export const STAGE_TITLE: Record<Stage, string> = {
  merge: "Ready to merge",
  review: "Waiting for a review",
  author: "Waiting on the author",
  draft: "Drafts",
};

const STAGES = Object.keys(STAGE_TITLE) as Stage[];

export type PullFilter = "quick" | "first" | "people";

/** A change this small can be reviewed in a few minutes. */
const QUICK_LINES = 60;

export const FILTERS: Record<PullFilter, { label: string; keep: (pr: BoardPull) => boolean }> = {
  quick: { label: "Quick to review", keep: (pr) => pr.additions + pr.deletions <= QUICK_LINES },
  first: { label: "First-time authors", keep: (pr) => pr.firstTime },
  people: { label: "Without bots", keep: (pr) => !pr.isBot },
};

/** The filters that would change the list without emptying it. */
export const usefulFilters = (pulls: readonly BoardPull[]): PullFilter[] =>
  (Object.keys(FILTERS) as PullFilter[]).filter((f) => {
    const kept = pulls.filter(FILTERS[f].keep).length;
    return kept > 0 && kept < pulls.length;
  });

/** Those that have every word in the title, "#number" or the author's name. */
export function searchBoard<T extends Pick<BoardPull, "title" | "number" | "author">>(items: readonly T[], query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const searched = `${item.title} #${item.number} ${item.author}`.toLowerCase();
    return words.every((word) => searched.includes(word));
  });
}

const WEEK = 7 * 86_400_000;

/** How many people the project keeps waiting, or null when nobody has waited long. `all` is false while more pull requests can be loaded. */
export function waitingLongest(pulls: readonly BoardPull[], all: boolean, now: number): string | null {
  const late = new Set(pulls.filter((pr) => pr.stage === "review" && !pr.isBot && now - Date.parse(pr.since) > WEEK).map((pr) => pr.author));
  if (late.size === 0) return null;
  return `${all ? "" : "At least "}${late.size === 1 ? "1 person has" : `${late.size} people have`} waited more than a week for a review`;
}

/** Whoever has waited longest comes first where the maintainers are the ones to act. */
export function groupPulls(pulls: readonly BoardPull[], filter: PullFilter | null = null): { stage: Stage; title: string; data: BoardPull[] }[] {
  const kept = filter ? pulls.filter(FILTERS[filter].keep) : pulls;
  return STAGES.map((stage) => {
    const oldestFirst = stage === "merge" || stage === "review" ? 1 : -1;
    const data = kept.filter((pr) => pr.stage === stage).sort((a, b) => (Date.parse(a.since) - Date.parse(b.since)) * oldestFirst);
    return { stage, title: STAGE_TITLE[stage], data };
  }).filter((group) => group.data.length > 0);
}

/** Adds the next page. A pull request that changed in between can be on both. */
export function addPage(board: Board, page: Board): Board {
  const pulls = new Map([...board.pulls, ...page.pulls].map((pr) => [pr.number, pr]));
  return { ...board, pulls: [...pulls.values()], next: page.next };
}

/** Without what was closed since it was read. */
export function withoutGone(board: Board, gone: ReadonlySet<string>): Board {
  const isHere = ({ number }: { number: number }) => !gone.has(itemKey(board, number));
  const [pulls, issues] = [board.pulls.filter(isHere), board.issues.filter(isHere)];
  return {
    ...board, pulls, issues,
    totalPulls: board.totalPulls - (board.pulls.length - pulls.length),
    totalIssues: board.totalIssues - (board.issues.length - issues.length),
  };
}

export const ISSUE_FILTERS: Record<IssueFilter, string> = { free: "Free to take", starter: "For newcomers" };

export const isTaken = (issue: Pick<BoardIssue, "assigned" | "hasPull">): boolean => issue.assigned || issue.hasPull === true;

/** Adds the next page of issues. */
export function addIssues(shown: IssuePage, page: IssuePage): IssuePage {
  const issues = new Map([...shown.issues, ...page.issues].map((i) => [i.number, i]));
  return { ...page, issues: [...issues.values()] };
}

/** Those nobody answered come first. GitHub can't leave out the ones with a pull request, so "free" does it here. */
export function groupIssues(issues: readonly BoardIssue[], filter: IssueFilter | null): { title: string; data: BoardIssue[] }[] {
  const kept = filter === "free" ? issues.filter((i) => !isTaken(i)) : issues;
  return [
    { title: "No answer yet", data: kept.filter((i) => i.comments === 0) },
    { title: "Being discussed", data: kept.filter((i) => i.comments > 0) },
  ].filter(({ data }) => data.length > 0);
}

export function sizeOf({ additions, deletions, files }: Pick<BoardPull, "additions" | "deletions" | "files">): string {
  return `+${additions} −${deletions} in ${files} ${files === 1 ? "file" : "files"}`;
}

/** Reads "owner/name" or a GitHub address. Null when it is neither. */
export function parseProject(text: string): ProjectRef | null {
  const match = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([a-z\d][a-z\d-]{0,38})\/([\w.-]{1,100})(?:[/?#].*)?$/i.exec(text.trim());
  if (!match) return null;
  const repo = match[2].replace(/\.git$/, "");
  return /^\.*$/.test(repo) ? null : { owner: match[1], repo };
}

/** A link to one pull request or issue, copied from GitHub. */
export function parseItem(text: string): (ProjectRef & { kind: "pull" | "issue"; number: number }) | null {
  const project = parseProject(text);
  const [, kind, number] = /^\S*github\.com\/[^/\s]+\/[^/\s]+\/(pull|issues)\/(\d{1,9})(?:[/?#]\S*)?$/i.exec(text.trim()) ?? [];
  return project && number ? { ...project, kind: kind.toLowerCase() === "pull" ? "pull" : "issue", number: Number(number) } : null;
}

export const countOf = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;
