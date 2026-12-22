// What a project usually expects of a pull request, judged by plain rules.
// Everything here is text other people wrote: it is only ever compared, never
// obeyed. When the evidence is thin a rule answers null, because a wrong
// warning is worse than none.
import type { Check, Comparison, MergedPull } from "./index.ts";

export interface CheckupItem {
  id: string;
  status: "ok" | "warn" | "unknown";
  title: string;
  detail: string;
  url?: string;
  /** What to ask Claude, when a change to the code would fix it. */
  ask?: string;
}

/** A guide or template, with its page on GitHub. */
export interface Doc {
  text: string;
  url: string;
}

const MAX_TEXT = 40_000;
/** How many recent pull requests it takes to call something usual, and how many of them must agree. */
const ENOUGH = 8;
const MOST = 0.75;
/** For habits that even merged pull requests often skip, such as ticking a box. */
const NEARLY_ALL = 0.9;

const usual = (answers: readonly boolean[], share = MOST): boolean =>
  answers.length >= ENOUGH && answers.filter(Boolean).length >= answers.length * share;

const quote = (text: string): string => {
  const line = text.replace(/\s+/g, " ").trim();
  return `"${line.length > 80 ? `${line.slice(0, 79)}…` : line}"`;
};

/** Letters and digits only, so formatting and punctuation don't matter. */
const plain = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** GitHub hides HTML comments, and everything after one that never ends. */
function withoutComments(text: string): string {
  const rest = text.slice(0, MAX_TEXT);
  let shown = "";
  for (let at = 0; ; ) {
    const open = rest.indexOf("<!--", at);
    if (open < 0) return shown + rest.slice(at);
    shown += rest.slice(at, open);
    const close = rest.indexOf("-->", open);
    if (close < 0) return shown;
    at = close + 3;
  }
}

// ---- Title

const TICKET = /\b[A-Z][A-Z0-9]{1,9}-\d{1,6}\b/;
const TYPES = /^(?:build|chore|ci|deps|docs?|feat|fix|perf|refactor|revert|style|tests?)(?:\([^()]{1,60}\))?!?:/i;

const TITLE_STYLES = [
  { used: (t: string) => TICKET.test(t), fits: (t: string) => TICKET.test(t), wants: "name a ticket" },
  // Projects add types of their own, so any single word passes.
  { used: (t: string) => TYPES.test(t), fits: (t: string) => /^[a-z][\w-]{1,20}(?:\([^()]{1,60}\))?!?:/i.test(t), wants: "start with the type of change and a colon" },
  { used: (t: string) => /^\[[^[\]]{1,60}\]/.test(t), fits: (t: string) => /^\[/.test(t), wants: "start with an area in square brackets" },
];

export function titleItem(title: string, merged: readonly MergedPull[], url: string): CheckupItem | null {
  const titles = merged.map((m) => m.title.slice(0, 300));
  const styles = TITLE_STYLES.filter((style) => usual(titles.map(style.used)));
  // GitHub names these itself.
  if (!styles.length || /^revert\b/i.test(title)) return null;
  const missed = styles.find((style) => !style.fits(title.slice(0, 300)));
  if (!missed) return { id: "title", status: "ok", title: "Title", detail: "It follows the pattern this project's recent pull requests use.", url };
  // One that starts with its ticket shows the pattern best.
  const examples = titles.filter(missed.used);
  const example = examples.find((t) => /^[A-Z]/.test(t) && t.search(TICKET) === 0) ?? examples[0];
  return {
    id: "title",
    status: "warn",
    title: "Title",
    detail: `Most recent pull request titles here ${missed.wants}, for example ${quote(example)}. This title doesn't.`,
    url,
  };
}

// ---- Description

interface Box {
  label: string;
  ticked: boolean;
}
interface Section {
  name: string;
  /** Its text without checkboxes, one entry per line that says something. */
  lines: string[];
  boxes: number;
}

function headingOf(line: string): string | null {
  const text = line.trim();
  const found = /^#{1,6}\s+(\S.*)$/.exec(text) ?? /^\*\*([^*]+)\*\*:?$/.exec(text);
  return found ? found[1] : null;
}

/** A description cut at its headings, or only at the ones in `known`. */
function read(text: string, known?: ReadonlyMap<string, Section>) {
  const sections = new Map<string, Section>();
  const boxes = new Map<string, Box>();
  let current: Section = { name: "", lines: [], boxes: 0 };
  sections.set("", current);
  for (const line of withoutComments(text).split("\n")) {
    const name = headingOf(line);
    const key = name === null ? "" : plain(name);
    if (name !== null && key && !sections.has(key) && (!known || known.has(key))) {
      current = { name, lines: [], boxes: 0 };
      sections.set(key, current);
      continue;
    }
    const box = /^[-*+]\s+\[([ xX]?)\]\s*(\S.*)$/.exec(line.trim());
    if (box) {
      current.boxes++;
      boxes.set(plain(box[2]), { label: box[2], ticked: box[1].trim() !== "" });
    } else if (plain(line)) current.lines.push(plain(line));
  }
  return { sections, boxes };
}

const listed = (names: string[]): string => names.slice(0, 3).map(quote).join(", ") + (names.length > 3 ? ` and ${names.length - 3} more` : "");

/** `template` is null when the project has none, and undefined when it could not be read. */
export function descriptionItem(body: string, template: Doc | null | undefined, merged: readonly MergedPull[], url: string): CheckupItem {
  const item = (status: CheckupItem["status"], detail: string, at = url): CheckupItem => ({ id: "description", status, title: "Description", detail, url: at });
  if (!withoutComments(body).trim()) return item("warn", "The description is empty. Say what changed and why, so a reviewer knows what to look for.");
  if (template === undefined) return item("unknown", "The project's description template could not be read, so only an empty description was ruled out.");
  const filled = "The description is filled in.";
  if (!template) return item("ok", filled);

  const asked = read(template.text);
  const mine = read(body, asked.sections);
  const askedLines = new Set([...asked.sections.values()].flatMap((s) => s.lines));
  const untouched = (section: Section) => section.lines.every((line) => askedLines.has(line));
  if ([...mine.sections.values()].every(untouched) && [...mine.boxes].every(([key, box]) => !box.ticked && asked.boxes.has(key))) {
    return item("warn", "The description is still the project's template. Fill in its sections with what changed and why.", template.url);
  }

  // A section or box counts only when the people whose work was merged fill it in.
  const others = merged.filter((m) => m.body.trim()).map((m) => read(m.body, asked.sections));
  const headings = [...asked.sections.keys()].filter(Boolean);
  const used = (it: ReturnType<typeof read>) => headings.filter((key) => it.sections.has(key)).length;
  if (headings.length >= 2 && used(mine) === 0 && usual(others.map((o) => used(o) >= headings.length / 2))) {
    return item("warn", `Most recent pull requests here use the project's template, and this one has none of its sections, such as ${quote(asked.sections.get(headings[0])!.name)}.`, template.url);
  }
  const empty = headings.filter((key) => {
    const section = mine.sections.get(key);
    // A checklist is judged by its boxes.
    if (!section || !untouched(section) || asked.sections.get(key)!.boxes) return false;
    return usual(others.flatMap((o) => (o.sections.has(key) ? [!untouched(o.sections.get(key)!)] : [])), NEARLY_ALL);
  });
  const unticked = [...asked.boxes].filter(
    ([key]) => mine.boxes.get(key)?.ticked === false && usual(others.flatMap((o) => (o.boxes.has(key) ? [o.boxes.get(key)!.ticked] : [])), NEARLY_ALL),
  );
  const problems = [
    ...(empty.length ? [`Not filled in yet: ${listed(empty.map((key) => asked.sections.get(key)!.name))}.`] : []),
    ...(unticked.length ? [`Not ticked yet: ${listed(unticked.map(([, box]) => box.label))}. Tick what you have done.`] : []),
  ];
  return problems.length ? item("warn", problems.join(" "), template.url) : item("ok", filled);
}

// ---- Linked issue

// Strict for what others did, so a stray "#12" doesn't make a habit. Lenient for this one.
const LINKS_ISSUE = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s{1,3}(?:[\w.-]{1,60}\/[\w.-]{1,60})?#\d+|\/issues\/\d+|\/browse\/[A-Z][A-Z0-9]{1,9}-\d+/gi;
const MENTIONS_ISSUE = /#\d+|\/(?:issues|browse|discussions|pull|ticket)\/[\w-]*\d|\b[A-Z][A-Z0-9]{1,9}-\d+/g;

export function issueItem(pull: { title: string; body: string }, template: Doc | null | undefined, merged: readonly MergedPull[], url: string): CheckupItem | null {
  const matches = (text: string, pattern: RegExp) => (text.slice(0, MAX_TEXT).match(pattern) ?? []).map((m) => m.toLowerCase());
  // A placeholder such as "Fixes #123" is not a link.
  const placeholders = new Set([...matches(template?.text ?? "", LINKS_ISSUE), ...matches(template?.text ?? "", MENTIONS_ISSUE)]);
  const has = (text: string, pattern: RegExp) => matches(withoutComments(text), pattern).some((m) => !placeholders.has(m));
  if (!usual(merged.map((m) => TICKET.test(m.title) || /#\d+/.test(m.title) || has(m.body, LINKS_ISSUE)), NEARLY_ALL)) return null;
  const item = { id: "issue", title: "Linked issue", url };
  return has(`${pull.title}\n${pull.body}`, MENTIONS_ISSUE)
    ? { ...item, status: "ok", detail: "The issue it is about is mentioned." }
    : { ...item, status: "warn", detail: "Most recent pull requests here name the issue they are about, and this one doesn't seem to. If there is one, add it to the description." };
}

// ---- Base branch

export function baseItem(base: string, merged: readonly MergedPull[], url: string): CheckupItem | null {
  const counts = new Map<string, number>();
  for (const { baseBranch } of merged) counts.set(baseBranch, (counts.get(baseBranch) ?? 0) + 1);
  const [main] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (main === undefined || !usual(merged.map((m) => m.baseBranch === main))) return null;
  const item = { id: "base", title: "Base branch", url };
  if (base === main) return { ...item, status: "ok", detail: `It targets ${main}, like recent pull requests here.` };
  // Others go there too, or it is a release branch, so it is likely meant.
  if (counts.has(base) || /\d/.test(base)) return null;
  return { ...item, status: "warn", detail: `Recent pull requests here were merged into ${main}, and this one targets ${base}. Unless that is intended, change its base branch on GitHub.` };
}

// ---- What a guide says

/** Sentences of a Markdown file, without code. Lines wrapped by hand are joined again. */
function sentences(text: string): string[] {
  const blocks: string[] = [];
  let inCode = false;
  let open = false;
  // Templates often give their instructions in HTML comments, so those are read too.
  for (const raw of text.slice(0, MAX_TEXT).replace(/<!--|-->/g, " ").split("\n")) {
    const line = raw.trim();
    if (/^(?:```|~~~)/.test(line)) inCode = !inCode;
    if (inCode || !line || line.startsWith("```")) {
      open = false;
      continue;
    }
    if (open && !/^(?:[-*+>#|]|\d+[.)])/.test(line)) blocks[blocks.length - 1] += ` ${line}`;
    else blocks.push(line);
    open = !line.startsWith("#");
  }
  return blocks.flatMap((block) => block.split(/[.!?;]\s/)).map((s) => s.replace(/[*_`]/g, "").slice(0, 400));
}

// The project combines commits itself, or doesn't want it done.
const SQUASHED_FOR_YOU =
  /\b(?:no need|never|avoid|instead of|(?:do|does|should|need|must) not|(?:do|does|should|need|must)n['’]?t|we['’]ll|we will|automatically|maintainers?)\b.{0,40}\bsquash|\b(?:are|is|gets?|be) (?:\w+ )?squashed|\bsquash(?:ed|ing)?\b.{0,40}\b(?:on merge|when merg|before merg|upon merg|by (?:a |the )?maintainer|automatically)|\bsquash[- ](?:and[- ])?merg/i;
const OPTIONAL = /\b(?:may|can|could|might|consider|optional(?:ly)?|if you (?:want|like|prefer|wish))\b/i;
const ONE_COMMIT = [
  /\b(?:squash|combine|collapse|condense)\w*\b.{0,80}\b(?:in)?to (?:just |only |exactly )?(?:a )?(?:one|single|1) (?:\w+ )?commit\b/i,
  /\bsquash\w*\b.{0,30}\bcommits\b.{0,30}\binto (?:just |only )?one\b/i,
  /\b(?:one|single|1) commit (?:per|for each|for every) (?:pull request|pr|merge request)\b/i,
  /^(?!.*\b(?:if|when)\b.{0,60}\b(?:one|single) commit).*\b(?:pull requests?|prs?)\b.{0,30}\b(?:must|should|needs? to|ha(?:s|ve) to)\b.{0,30}\b(?:one|single|1) commit\b/i,
];
const MANY_THEN_SQUASH = [/\b(?:more than (?:one|1)|multiple|several) commits?\b/i, /\bsquash/i, /\b(?:must|should|please|needs? to|ha(?:s|ve) to|required?)\b/i];

/** Whether a guide or template asks contributors to keep a pull request to one commit. */
export function asksForOneCommit(text: string): boolean {
  const all = sentences(text);
  if (all.some((s) => SQUASHED_FOR_YOU.test(s))) return false;
  return all.some((s) => !OPTIONAL.test(s) && (ONE_COMMIT.some((r) => r.test(s)) || MANY_THEN_SQUASH.every((r) => r.test(s))));
}

/** The check that enforces one commit, if the project has one. */
export const oneCommitCheck = (checks: readonly Check[]): Check | undefined =>
  checks.find((c) => /\b(?:one|single)[ _-]?commit\b|\bcommit[ _-]?count\b/i.test(c.name));

/** `asked` is the guide or template that asks for it. `check` decides when there is one. */
export function oneCommitItem(commits: number, asked: Doc | null, check: Check | undefined, url: string): CheckupItem | null {
  if (!asked && !check) return null;
  const at = asked?.url || check?.url || url;
  const item = { id: "one-commit", title: "One commit", url: at };
  if (commits <= 1) return { ...item, status: "ok", detail: "The project asks for one commit, and that is what this has." };
  if (check?.state === "passed") return { ...item, status: "ok", detail: `The project's ${quote(check.name)} check passed.` };
  return { ...item, status: "warn", detail: `The project asks for one commit per pull request, and this has ${commits}, not counting merges. Combine them into one.` };
}

// ---- AI

const AI_WORK = [
  /\b(?:AI|LLMs?|GenAI|Copilot|ChatGPT)[- ](?:generated|assisted|written|authored|assistance|assistants?|coding|policy|disclosure|usage|slop)\b/,
  /\bdisclos\w*\b.{0,80}\b(?:AI|LLMs?|Copilot|ChatGPT|Claude)\b/,
  /\b(?:AI|LLMs?|Copilot|ChatGPT|Claude)\b.{0,80}\bdisclos/,
  /\b(?:generated|written|created|assisted|help|assistance) (?:by|with|using|from|of) (?:an? )?(?:generative )?(?:AI|LLMs?|Copilot|ChatGPT|Claude)\b/,
];

/** Which document has a rule about AI-assisted contributions, if any. Whether it was followed can't be told. */
export function aiItem(docs: readonly { name: string; doc: Doc }[]): CheckupItem | null {
  const found = docs.find(({ doc }) => sentences(doc.text).some((s) => AI_WORK.some((r) => r.test(s))));
  if (!found) return null;
  return {
    id: "ai",
    status: "unknown",
    title: "AI disclosure",
    detail: `The project's ${found.name} mentions AI-assisted work. Read what it asks for, and follow it if AI helped with this.`,
    ...(found.doc.url ? { url: found.doc.url } : {}),
  };
}

// ---- Open conversations

export function conversationsItem(resolved: readonly boolean[], complete: boolean, url: string): CheckupItem {
  const item = { id: "conversations", title: "Open conversations", url };
  const open = resolved.filter((r) => !r).length;
  if (open) {
    return {
      ...item,
      status: "warn",
      detail: `${complete ? "" : "At least "}${open} review conversation${open === 1 ? " is" : "s are"} not resolved. Some projects don't merge until every one is: answer or fix each, then resolve it on GitHub.`,
    };
  }
  if (!complete) return { ...item, status: "unknown", detail: "There are too many review conversations to check them all." };
  return { ...item, status: "ok", detail: resolved.length ? "Every review conversation is resolved." : "There are no open review conversations." };
}

// ---- Tests

const SOURCE = /\.(?:[cm]?[jt]sx?|py|go|rb|php|java|kt|cs|swift|scala|dart|vue|svelte|ex|rs)$/;
const TEST = /(?:^|\/)(?:tests?|__tests__|specs?|e2e|cypress|playwright)\/|[._-](?:test|spec)s?\.\w+$|(?:^|\/)test_[^/]+$|(?:Tests?|Spec)\.\w+$/;
/** A change smaller than this seldom needs a test of its own. */
const MIN_LINES = 10;

/** The changed file whose folder shows whether tests were forgotten. Null when some were changed, or there is nothing to test. */
export function untestedFile({ files, truncated }: Comparison): string | null {
  if (truncated || files.some((f) => TEST.test(f.path))) return null;
  const [largest] = files
    .filter((f) => SOURCE.test(f.path) && !/\.(?:d|config|stories)\.\w+$/.test(f.path) && f.status === "modified" && f.additions >= MIN_LINES)
    .sort((a, b) => b.additions - a.additions);
  return largest?.path ?? null;
}

/** `folder` has the names next to `path`. Only a test that already exists for that very file counts. */
export function testsItem(path: string, folder: readonly string[], url: string): CheckupItem | null {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const stem = name.slice(0, name.lastIndexOf("."));
  const test = folder.find((f) =>
    f.startsWith(stem) ? /^(?:[._-](?:test|spec)s?|Tests?|Spec)\.\w+$/.test(f.slice(stem.length)) : f.startsWith(`test_${stem}.`),
  );
  if (!test) return null;
  // The path goes into an instruction, so one that could read as words of its own is left out.
  const safe = /^[\w./@+-]{1,200}$/.test(path) && /^[\w.@+-]{1,100}$/.test(test);
  return {
    id: "tests",
    status: "warn",
    title: "Tests",
    detail: `${name} changed, but its tests in ${test} did not. If the behaviour is different now, a test for it would help.`,
    url,
    ...(safe ? { ask: `Update ${test}, next to ${path}, so its tests cover what this pull request changed in ${name}. Follow the style of the tests already there, and change nothing else.` } : {}),
  };
}
