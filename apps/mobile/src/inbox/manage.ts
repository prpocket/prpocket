// Looking after one issue or pull request: who is on it, whether it is open, and the checks
// that wait for a maintainer. The shapes are copied from docs/API.md section 3.
import { ApiError } from "./http.ts";
import type { ProjectRef, SetupReport } from "./types.ts";

export interface Person {
  login: string;
  name?: string;
}

export interface Milestone {
  number: number;
  title: string;
}

export interface ManageView {
  kind: "issue" | "pull";
  author: string;
  state: "open" | "closed" | "merged";
  /** Whether the user is on the project's team. */
  canTriage: boolean;
  canClose: boolean;
  canReopen: boolean;
  /** The next six are missing from an older backend. */
  canEdit?: boolean;
  canDraft?: boolean;
  /** Only for pull requests. */
  draft?: boolean;
  canLock?: boolean;
  locked?: boolean;
  milestone?: Milestone;
  assignees: Person[];
  /** Asked to review. */
  requested: Person[];
  /** Who GitHub thinks knows this code. */
  suggested: Person[];
}

export interface StateChange {
  state: "open" | "closed";
  /** Where a reopened pull request can be read. */
  id?: string;
  /** What became of the message that was sent along. */
  comment?: "posted" | "failed";
}

/** What starting a pull request's waiting checks would run. */
export interface WaitingChecks {
  headSha: string;
  author: string;
  canApprove: boolean;
  runs: { id: number; name: string; url: string }[];
  /** The changed files that decide what runs. */
  files: { path: string; patch?: string; additions: number; deletions: number; note?: string }[];
  /** How many other files it changes. */
  others: number;
  /** Something is missing above and has to be read on GitHub. */
  truncated: boolean;
  url: string;
}

export type Item = ProjectRef & { number: number };
export const manageKey = ({ owner, repo, number }: Item): string => `${owner}/${repo}#${number}`.toLowerCase();

export interface Question {
  title: string;
  message: string;
  action: string;
}

const same = (a: string, b: string | null) => a.toLowerCase() === b?.toLowerCase();

/** What to confirm before someone is put on or off a list. */
export function personQuestion(which: "assignees" | "reviewers", login: string, on: boolean, { owner, repo, number }: Item, me: string | null): Question {
  const where = `${owner}/${repo}`;
  const who = same(login, me) ? "yourself" : login;
  if (on) {
    const told = same(login, me) ? "" : ` GitHub tells ${login}.`;
    return which === "reviewers"
      ? { title: `Ask ${who} to review #${number}?`, message: `Everyone can see this in ${where}.${told}`, action: "Ask" }
      : { title: `Assign ${who} to #${number}?`, message: `Everyone can see this in ${where}.${told}`, action: "Assign" };
  }
  return which === "reviewers"
    ? { title: `Stop asking ${who} to review #${number}?`, message: `The request in ${where} is taken back.`, action: "Take back" }
    : { title: `Take ${who} off #${number}?`, message: `${same(login, me) ? "You are" : `${login} is`} no longer assigned in ${where}.`, action: "Take off" };
}

export function stateQuestion(kind: ManageView["kind"], state: "open" | "closed", message: string, { owner, repo, number }: Item, own: boolean): Question {
  const where = `${owner}/${repo}`;
  if (state === "open") return { title: `Reopen #${number}?`, message: `Everyone can see this in ${where}.`, action: "Reopen" };
  const words = message.trim() ? `Everyone can read your message in ${where}.` : own ? `Everyone can see this in ${where}.` : `This is in ${where}. You didn't write a message. A few words help the person who opened it.`;
  return { title: kind === "pull" ? `Close #${number} without merging?` : `Close #${number}?`, message: `${words} You can reopen it.`, action: "Close" };
}

export function startQuestion({ runs, author, headSha }: Pick<WaitingChecks, "runs" | "author" | "headSha">, { owner, repo, number }: Item): Question {
  const them = runs.length === 1 ? "this check" : `these ${runs.length} checks`;
  return {
    title: `Start ${them} for #${number}?`,
    message: `This runs ${author}'s code, at commit ${headSha.slice(0, 7)}, on the machines of ${owner}/${repo}.`,
    action: "Start",
  };
}

/** "Lint, Test ×2" */
export function runNames(runs: readonly { name: string }[]): string {
  const counts = new Map<string, number>();
  for (const { name } of runs) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name)).join(", ");
}

/** Who to offer: the first ones on top, nobody twice, and nobody who is on the list already. */
export function peopleToOffer(first: readonly Person[], found: readonly Person[], taken: readonly string[]): Person[] {
  const seen = new Set(taken.map((login) => login.toLowerCase()));
  return [...first, ...found].filter(({ login }) => !seen.has(login.toLowerCase()) && seen.add(login.toLowerCase()));
}

/** Whether PRPocket is known to have no access to the item's own repository. It is only looked into where the AI works. */
export const lacksAccess = ({ owner, repo, home, setup }: ProjectRef & { home?: ProjectRef; setup?: SetupReport }): boolean =>
  home !== undefined && `${home.owner}/${home.repo}`.toLowerCase() === `${owner}/${repo}`.toLowerCase() && (setup?.checks.some((c) => c.id === "app-access" && c.status === "missing") ?? false);

/** What went wrong. After a write without an answer, it may have worked. */
export function explain(error: unknown, writing: boolean): string {
  if (!(error instanceof ApiError)) return error instanceof Error ? error.message : "Something went wrong.";
  if (error.code === "not_found") return "PRPocket can't manage this one. You can do it on GitHub.";
  return writing && error.code === "network" ? `${error.message} It may have worked all the same, so look on GitHub before you try again.` : error.message;
}
