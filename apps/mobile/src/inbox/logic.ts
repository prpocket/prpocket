import { type Agent, agentOf } from "../agents.ts";
import type { PrDetail, Badge, PrCheck, PrSummary, PrThread, Reviewer, Role, RunView } from "./types.ts";
import { dropHidden, showHidden } from "./visible.ts";

/** Most urgent first. */
const ORDER: Badge[] = ["review_requested", "new_commits", "needs_reply", "ci_failing", "conflict", "bot_review", "approved", "ci_waiting", "stale"];

export const BADGE_LABEL: Record<Badge, string> = {
  needs_reply: "Needs reply",
  ci_failing: "CI failing",
  conflict: "Merge conflict",
  bot_review: "Bot review",
  approved: "Approved",
  ci_waiting: "CI waiting",
  stale: "Stale",
  review_requested: "Review requested",
  new_commits: "New commits",
};

/** Without a name, for where it is clear who is meant. */
export const RUN_LABEL: Record<RunView["state"], string> = {
  queued: "Starting",
  running: "Working",
  staged: "The change is ready",
  confirmed: "Pushed to the PR",
  failed: "No change made",
  unknown: "Status unknown",
  discarded: "Discarded",
  answered: "Answered",
  replaced: "Continued in a follow-up",
  aside: "Set aside, next to another try",
};

const ASKING = /^(what|what's|whats|why|how|where|who|when|which|is|are|was|were|does|do|did|has|have|should)\b/i;
const TELL = /^(explain|describe|summari[sz]e|tell me|show me)\b/i;
const CHANGING = /\b(fix|add|remove|make|rename|replace|change it)\b/i;

/** Whether these words only want an answer. The AI would be sent to change code for them otherwise. */
export function wantsAnswer(words: string): boolean {
  const said = words.trim();
  const asked = said.replace(/^((please|can you|could you|would you|will you)\s+)+/i, "");
  if (TELL.test(asked)) return !CHANGING.test(asked);
  // "Can you rename this?" is a request, however it ends.
  if (asked !== said) return false;
  // "And on Windows?" follows an answer, and is a question too.
  if (!ASKING.test(said)) return said.endsWith("?") && !CHANGING.test(said);
  return said.endsWith("?") || (/^(what|why|how)/i.test(said) && !CHANGING.test(said));
}

/** The agent's own words, which the server puts its name in front of. Null when the reason is not from the agent. */
export const saidOf = (reason: string): string | null => /^(?:Claude|Codex|Gemini) said:\s*([\s\S]*)$/.exec(reason)?.[1] ?? null;

/** A question that was sent as a change: the agent answered it, and rightly changed nothing. */
export const onlyAnswered = ({ state, mode, instruction = "", reason = "" }: Pick<RunView, "state" | "mode"> & Partial<Pick<RunView, "instruction" | "reason">>): boolean =>
  state === "failed" && mode !== "ask" && saidOf(reason) !== null && wantsAnswer(instruction.split("\n")[0]);

/** The stages before the agent has anything to do. */
const READYING = /^(Starting a machine|Getting your code|Preparing the project)$/;

export function runLabel(run: Pick<RunView, "state" | "mode"> & Partial<Pick<RunView, "instruction" | "reason" | "agent" | "stages" | "references">>): string {
  const { state, mode } = run;
  const { name } = agentOf(run);
  if (state === "answered" || onlyAnswered(run)) return `${name} answered`;
  if (state === "queued") return `${name} is starting`;
  if (state === "running" && run.stages?.some((s) => s.state === "failed")) return `${name} ran into a problem`;
  if (state === "running" && run.stages?.some((s) => s.state === "running" && READYING.test(s.label))) return `${name} is getting ready`;
  if (state === "running" && run.stages?.length && run.stages.every((s) => s.state === "done")) return `${name} is finishing up`;
  if (state === "running" && mode === "ask" && run.references) return `${name} is looking at your ${run.references === 1 ? "picture" : "pictures"}`;
  if (state === "running") return mode === "ask" ? `${name} is reading the code` : `${name} is working`;
  if (state === "staged") return `${name}'s change is ready`;
  if (state === "failed" && mode === "ask") return "No answer";
  return RUN_LABEL[state] ?? state;
}

/** What to say while a step takes longer than it mostly does, or null. `seconds`: how long it has been at it. */
export function slowNote({ id, name }: Pick<Agent, "id" | "name">, seconds: number): string | null {
  if (seconds < (id === "gemini" ? 120 : 240)) return null;
  const why = id === "gemini" ? "This takes longer than usual. Google may be making Gemini wait, which happens most with a free key." : "This takes longer than usual.";
  return `${why} You can leave this page, and ${name} carries on.`;
}

/** Badges this version of the app knows. A newer backend may send more. */
export const knownBadges = (badges: readonly Badge[]): Badge[] => badges.filter((b) => ORDER.includes(b));

/** What stands between a pull request and its merge, in one word. */
export const prState = (badges: readonly Badge[]): "conflict" | "ci_failing" | "approved" | "open" =>
  (["conflict", "ci_failing", "approved"] as const).find((state) => badges.includes(state)) ?? "open";

const urgency = (pr: PrSummary): number => Math.min(ORDER.length, ...knownBadges(pr.badges).map((b) => ORDER.indexOf(b)));

/** By most urgent badge, then most recently updated. Does not change the input. */
export const sortInbox = (items: readonly PrSummary[]): PrSummary[] =>
  [...items].sort((a, b) => urgency(a) - urgency(b) || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

/** Adds a page, letting newer copies replace older ones. */
export function mergePage(items: readonly PrSummary[], page: readonly PrSummary[]): PrSummary[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  for (const item of page) byId.set(item.id, item);
  return [...byId.values()];
}

export const REVIEW_LABEL: Record<Reviewer["state"], string> = {
  requested: "Review requested",
  approved: "Approved",
  changes_requested: "Changes requested",
  commented: "Commented",
  dismissed: "Dismissed",
};

export const isActive = (state: RunView["state"]): boolean =>
  state === "queued" || state === "running" || state === "unknown" || state === "staged";

/** An older backend ignores the role it is asked for and sends the user's own. */
export const ofRole = (items: readonly PrSummary[], role: Role): PrSummary[] => items.filter((pr) => (pr.role ?? "author") === role);

const FOR_YOU: Record<Role, Badge[]> = {
  author: ["needs_reply", "ci_failing", "conflict", "bot_review"],
  reviewer: ["review_requested", "new_commits"],
};

const isForYou = (pr: PrSummary, role: Role): boolean => pr.activeRun?.state === "staged" || pr.badges.some((b) => FOR_YOU[role].includes(b));

export const countForYou = (items: readonly PrSummary[], role: Role): number => items.filter((pr) => isForYou(pr, role)).length;

const GROUPS: Record<Role, [forYou: string, forOthers: string]> = {
  author: ["Needs you", "Waiting on others"],
  reviewer: ["Waiting for you", "Waiting on the author"],
};

/** A list in the order the user works through it. Empty groups are left out. */
export function groupInbox(items: readonly PrSummary[], role: Role): { title: string; data: PrSummary[] }[] {
  const [forYou, forOthers] = GROUPS[role];
  const groups: Record<string, PrSummary[]> = { [forYou]: [], [forOthers]: [], Quiet: [] };
  for (const pr of items) groups[isForYou(pr, role) ? forYou : pr.badges.includes("stale") ? "Quiet" : forOthers].push(pr);
  return Object.entries(groups).filter(([, data]) => data.length > 0).map(([title, data]) => ({ title, data }));
}

/** The badges to offer as filters, most urgent first. */
export const presentBadges = (items: readonly PrSummary[]): Badge[] => ORDER.filter((b) => items.some((pr) => pr.badges.includes(b)));

/** Every word must be in the title, "owner/repo" or "#number". */
export function filterPrs(items: readonly PrSummary[], query: string, badge: Badge | null): PrSummary[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((pr) => {
    const searched = `${pr.title} ${pr.owner}/${pr.repo} #${pr.number}`.toLowerCase();
    return (badge === null || pr.badges.includes(badge)) && words.every((word) => searched.includes(word));
  });
}

const STALE_MS = 5 * 60_000;

/** Whether the list is old enough to ask GitHub again without being told to. */
export const isStale = (syncedAt: string, now: number): boolean => now - Date.parse(syncedAt) > STALE_MS;

/** Something the user adds to an instruction. Claude can't see the PR, so its text goes along. */
export interface Attachment {
  id: string;
  title: string;
  text: string;
}

/** The server's limit. */
export const MAX_INSTRUCTION = 8_000;
const MAX_QUOTE = 2_000;

export function attachComment(thread: PrThread): Attachment {
  const where = thread.path ? ` on ${thread.path}${thread.line ? ` line ${thread.line}` : ""}` : "";
  const file = thread.path?.split("/").pop();
  return {
    id: thread.id,
    title: [thread.author.replace(/\[bot\]$/, "") || "Comment", file && `${file}${thread.line ? `:${thread.line}` : ""}`].filter(Boolean).join(" · "),
    text: `Review comment from ${thread.author || "a reviewer"}${where}:\n${plainText(thread.body).slice(0, MAX_QUOTE)}`,
  };
}

export function attachChecks(checks: readonly PrCheck[]): Attachment | null {
  const failed = checks.filter((c) => c.state === "failed").map((c) => c.name);
  if (failed.length === 0) return null;
  return { id: "checks", title: `${failed.length} failing ${failed.length === 1 ? "check" : "checks"}`, text: `Failing checks: ${failed.join(", ")}` };
}

/** Only when it may help: a needless update adds a commit and restarts everyone's checks. */
export const canUpdateBranch = (pr: PrDetail, run: RunView | null): boolean =>
  (pr.behindBy ?? 0) > 0 && pr.checks.some((c) => c.state === "failed") && !pr.badges.includes("conflict") && !(run && isActive(run.state));

/** Checks that failed and are over. Restarting some while others run would only confuse. */
export const canRerun = (pr: PrDetail, run: RunView | null): boolean =>
  pr.role !== "reviewer" && pr.checks.some((c) => c.state === "failed") && !pr.checks.some((c) => c.state === "running") && !(run && isActive(run.state));

/** The page right after the checks were started, before GitHub shows it. */
export const rerunning = (pr: PrDetail, headSha: string): PrDetail => ({
  ...pr,
  headSha,
  checks: pr.checks.map((c) => (c.state === "failed" ? { ...c, state: "running" } : c)),
  badges: pr.badges.filter((b) => b !== "ci_failing"),
  failure: undefined,
});

/** Said before anything that replaces a branch's history. */
export const historyWarning = (branch: string): string =>
  `This replaces the history of ${showHidden(branch)}. Anyone with a local copy, you included, must reset theirs to match before working on it again.`;

/** What the server says when the latest code can't be merged in without decisions. */
export const isConflict = (error: unknown): boolean => error instanceof Error && /conflicts with this PR/i.test(error.message);

export const CONFLICT: Attachment = {
  id: "conflict",
  title: "Merge conflict",
  text: "This branch conflicts with the original project. Merge the project's latest code and resolve the conflicts, keeping the intent of both sides.",
};

/** The first line is the title the question gets in the app. */
export const EXPLAIN = `Explain this pull request

Help me review it. Use these four short parts:
1. What it does and why, for someone who doesn't know this part of the project.
2. Where to look first: the two or three places that matter most.
3. What could go wrong: bugs, missing tests, security, and changes the description doesn't mention.
4. Questions worth asking the author.
Leave out a part when there is nothing real to say.`;

/** Exactly what Claude is told: the user's words, then what they attached. */
export function buildInstruction(words: string, attachments: readonly Attachment[]): string {
  const task = words.trim() || (attachments.length > 0 ? "Fix the following on this branch." : "");
  return [task, ...attachments.map((a) => dropHidden(a.text))].filter(Boolean).join("\n\n");
}

/** Those that still fit in one instruction, each once. */
export function fitting(words: string, wanted: readonly (Attachment | null)[]): Attachment[] {
  const attachments: Attachment[] = [];
  for (const a of wanted) {
    if (a && !attachments.some((x) => x.id === a.id) && buildInstruction(words, [...attachments, a]).length <= MAX_INSTRUCTION) attachments.push(a);
  }
  return attachments;
}

export interface DiffLine {
  kind: "add" | "del" | "context" | "hunk" | "note";
  text: string;
  /** Line in the new file, or in the old one for removed lines. */
  number?: number;
}

/** GitHub's patch text as numbered lines, with nothing hidden in them. */
export function parsePatch(patch: string): DiffLine[] {
  let before = 0;
  let after = 0;
  return patch.split("\n").map((written): DiffLine => {
    const line = showHidden(written);
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@ ?(.*)$/.exec(line);
    if (hunk) {
      before = Number(hunk[1]);
      after = Number(hunk[2]);
      return { kind: "hunk", text: hunk[3] };
    }
    const rest = line.slice(1);
    if (line.startsWith("+")) return { kind: "add", text: rest, number: after++ };
    if (line.startsWith("-")) return { kind: "del", text: rest, number: before++ };
    // "\\ No newline at end of file"
    if (line.startsWith("\\")) return { kind: "note", text: rest.trim() };
    before++;
    return { kind: "context", text: rest, number: after++ };
  });
}

export const CHECK_LABEL: Record<PrCheck["state"], string> = {
  failed: "Failed",
  waiting_approval: "Waiting for approval",
  running: "Running",
  passed: "Passed",
};

const CHECK_ORDER = Object.keys(CHECK_LABEL);

/** Failed first. Does not change the input. */
export const sortChecks = (checks: readonly PrCheck[]): PrCheck[] =>
  [...checks].sort((a, b) => CHECK_ORDER.indexOf(a.state) - CHECK_ORDER.indexOf(b.state));

/** GitHub Markdown as readable plain text: hidden comments and characters, collapsed sections and HTML tags are dropped. Code is kept as it was written. */
export function plainText(markdown: string): string {
  // Set aside first, because "<Button>" and "**" mean something else in code.
  const code: string[] = [];
  const keep = (written: string) => `\u0000${code.push(written) - 1}\u0000`;
  let text = dropHidden(markdown)
    .replace(/\r\n/g, "\n")
    .replace(/^[ \t]*(`{3,})[^\n`]*\n([\s\S]*?)\n?[ \t]*\1[ \t]*$/gm, (_, _fence, written: string) => keep(written))
    .replace(/`([^`\n]+)`/g, (_, written: string) => keep(written))
    .replace(/<!--[\s\S]*?(-->|$)/g, "");
  // Innermost first, because review bots nest collapsed sections.
  let before;
  do {
    before = text;
    text = text.replace(/<details[^>]*>(?:(?!<details)[\s\S])*?<\/details>/gi, "");
  } while (text !== before);
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*/g, "")
    .replace(/`{3}[a-z]*\n?/gi, "")
    .replace(/^(\s*)[-*] /gm, "$1• ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .replace(/\u0000(\d+)\u0000/g, (_, n: string) => code[Number(n)]);
}

/**
 * A comment as text. Review bots often put everything in collapsed sections, and then what those
 * are called says more than the bare headings around them.
 */
export function readable(markdown: string): string {
  const said = plainText(markdown);
  const bare = markdown.replace(/^#{1,6}\s.*$/gm, "").replace(/^\s*(-{3,}|\*{3,}|_{3,})\s*$/gm, "");
  if (plainText(bare)) return said;
  const names: string[] = [];
  let depth = 0;
  for (const [tag, name] of dropHidden(markdown).replace(/<!--[\s\S]*?(-->|$)/g, "").matchAll(/<\/?details\b[^>]*>|<summary[^>]*>([\s\S]*?)<\/summary>/gi)) {
    if (/^<details/i.test(tag)) depth++;
    else if (/^<\/details/i.test(tag)) depth--;
    else if (depth === 1) names.push(plainText(name).replace(/&nbsp;/g, " ").replace(/\s+/g, " ").replace(/^[\s·]+/, "").trim());
  }
  const found = [...new Set(names.filter(Boolean))];
  return found.length > 0 ? found.map((n) => (found.length > 1 ? `• ${n}` : n)).join("\n") : said;
}

export function timeAgo(iso: string, now: number): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (Number.isNaN(minutes)) return "";
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  const days = Math.floor(minutes / (24 * 60));
  if (days < 60) return `${days} d ago`;
  return days < 365 ? `${Math.floor(days / 30)} mo ago` : `${Math.floor(days / 365)} y ago`;
}

/** Why a merge of hundreds of files shows only a few. */
export function mergeNote({ from, otherFiles }: { from: string; otherFiles: number }, shown: number, ai = "Claude"): string {
  const rest = otherFiles === 1 ? "The other file only takes in" : `The other ${otherFiles} files only take in`;
  const others = otherFiles > 0 ? ` ${rest} the project's latest code, exactly as it is there.` : "";
  return (shown === 0 ? `${ai} merged ${from}, and nothing needed a decision.` : `${ai} merged ${from}. Check the ${shown === 1 ? "file" : "files"} below.`) + others;
}
