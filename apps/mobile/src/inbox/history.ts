// What Claude did for the user: how the Claude tab sorts and words it, and what a run is shared or repeated as.
import { plainText, runLabel } from "./logic.ts";
import { CHECK_OUTPUT } from "./next.ts";
import type { RunHistory, RunLine, RunReport, RunView } from "./types.ts";

export const ITEM_LABEL = { done: "Done", partly: "Partly done", not_done: "Not done" } as const;
export const TESTS_LABEL = { passed: "Tests passed", failed: "Tests failed", not_run: "Tests not run" } as const;

export const isWorking = (state: RunView["state"]): boolean => state === "queued" || state === "running" || state === "unknown";
/** Whether nothing can happen to it any more. The server has the last word on `replaced`. */
export const isOver = (state: RunView["state"]): boolean => !isWorking(state) && state !== "staged" && state !== "aside";

/** Asking about more runs at once would use up what GitHub allows the user in an hour. */
const AT_ONCE = 3;

/** The runs to ask about now, taking turns so that none is left out. */
export const takeTurns = (ids: readonly string[], turn: number): string[] =>
  ids.length <= AT_ONCE ? [...ids] : Array.from({ length: AT_ONCE }, (_, i) => ids[(turn * AT_ONCE + i) % ids.length]);

/** "notes-app #12", or the branch when the pull request is no longer known. */
export function whereOf({ about, branch }: Pick<RunView, "about" | "branch">): string {
  if (!about) return "A pull request";
  if (about.ticket) return `${about.repo} ${about.ticket}`;
  return about.number === undefined ? [about.repo, branch].filter(Boolean).join(" · ") : `${about.repo} #${about.number}`;
}

export const stateLabel = (run: Pick<RunLine, "state" | "mode" | "about"> & Partial<Pick<RunLine, "asked" | "result">>): string =>
  run.state === "confirmed" && run.about?.kind === "issue" ? "Pushed to your branch" : runLabel(saidIn(run));

/** A line of the history, for what looks at a whole run. */
export const saidIn = ({ state, mode, asked, result }: Pick<RunLine, "state" | "mode"> & Partial<Pick<RunLine, "asked" | "result">>) => ({ state, mode, instruction: asked, reason: result });

/** On one line, however it was written. */
const flat = (markdown: string): string => plainText(markdown).replace(/\s+/g, " ");

/** The title of what it is about, then what came of it. */
export function linesOf(run: RunLine): { title: string; detail: string } {
  const asked = flat(run.asked);
  const title = run.about?.title ?? asked;
  return { title, detail: (run.result && flat(run.result)) || (title === asked ? "" : asked) };
}

const startOfDay = (ms: number): number => new Date(ms).setHours(0, 0, 0, 0);

function dayName(day: number, now: number): string {
  // Midday, because a day is an hour shorter or longer when the clocks change.
  const ago = Math.round((startOfDay(now) - day) / 86_400_000);
  if (ago <= 0) return "Today";
  if (ago === 1) return "Yesterday";
  const sameYear = new Date(day).getFullYear() === new Date(now).getFullYear();
  return new Date(day).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) });
}

/** Runs that are already in order, under the day they started on. */
export function byDay(items: readonly RunLine[], now: number): { title: string; data: RunLine[] }[] {
  const days = new Map<number, RunLine[]>();
  for (const item of items) {
    const day = startOfDay(Date.parse(item.createdAt));
    days.set(day, [...(days.get(day) ?? []), item]);
  }
  return [...days].map(([day, data]) => ({ title: dayName(day, now), data }));
}

/** The last week in numbers, or null when there is nothing to tell. */
export function weekStats(week: RunHistory["week"]): { count: number; label: string }[] | null {
  if (!week || week.changes + week.pushed + week.answers === 0) return null;
  return [
    { count: week.changes, label: week.changes === 1 ? "change made" : "changes made" },
    { count: week.pushed, label: "pushed" },
    { count: week.answers, label: week.answers === 1 ? "question answered" : "questions answered" },
  ];
}

/** The same request once more. The output of failing checks is left out, because the server adds what they say now. */
export function againOf({ instruction }: Pick<RunView, "instruction">): { words: string; includeFailures: boolean } {
  const cut = instruction.search(CHECK_OUTPUT);
  return cut < 0 ? { words: instruction, includeFailures: false } : { words: instruction.slice(0, cut), includeFailures: true };
}

const reportLines = ({ summary, items, tests, unsure }: RunReport): string[] => [
  summary,
  items.map((i) => `${ITEM_LABEL[i.status]}: ${i.text}`).join("\n"),
  tests ? `${TESTS_LABEL[tests.result]}${tests.note ? `: ${tests.note}` : ""}` : "",
  unsure.length > 0 ? `To check:\n${unsure.join("\n")}` : "",
];

const STATUS: Partial<Record<RunView["state"], string>> = {
  staged: "This change was not pushed yet.",
  aside: "This change was not pushed yet.",
  discarded: "This change was discarded.",
  replaced: "A later change took its place.",
};

/** Claude's report or answer as plain text for someone else, or null when there is none. What the user asked is not in it. */
export function shareText(run: RunView): string | null {
  const { about, report, answer } = run;
  const said = report ? reportLines(report).map(plainText).filter(Boolean).join("\n\n") : answer ? plainText(answer) : "";
  if (!said || isWorking(run.state)) return null;
  const where = about?.number === undefined ? "" : ` ${report ? "for" : "about"} ${about.owner}/${about.repo}#${about.number}${about.title ? `: ${about.title}` : ""}`;
  const status = report ? STATUS[run.state] : undefined;
  return withoutPrivate(`Claude's ${report ? "report" : "answer"}${where}${status ? `\n${status}` : ""}\n\n${said}\n\nWritten by Claude. It can be wrong.`);
}

/** Claude may quote what it saw. Access tokens and links to logs are not for others. */
const withoutPrivate = (text: string): string =>
  text
    .replace(/\b(gh[a-z]_|github_pat_|sk-ant-)[\w-]{10,}/g, "[token removed]")
    .replace(/https?:\/\/(github\.com\/[^\s)>\]]+\/actions\/|[^\s/]*\.(actions\.githubusercontent|blob\.core\.windows)\.(com|net)\/)[^\s)>\]]*/g, "[log link removed]");
