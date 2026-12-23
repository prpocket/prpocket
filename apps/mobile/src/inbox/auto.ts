// What the one box for Claude works out from the user's words: what it is about, what Claude should see, and which model.
// The user sees every choice before sending, and can change it.
import { type Attachment, fitting } from "./logic.ts";
import type { RunMode, RunModel } from "./types.ts";

/** What Claude could be shown about a pull request. */
export interface Offer {
  checks: Attachment | null;
  conflict: Attachment | null;
  /** Conversations, with who takes part and the file they are about. */
  talks: { attachment: Attachment; people: string[]; path?: string }[];
}

const EVERYTHING = /\b(everything|all of it|(get|make) (this|it) (ready|green|mergeable)|(fix|solve|sort out) (this|it|the (pr|pull request)))\s*[.!]*$/i;
const CHECKS = /\b(ci|pipeline|lint(er|ing)?|failing|checks|(checks?|builds?|tests?) (is |are |keeps? |still )*(fail\w*|broken|red)|failed (checks?|builds?|tests?))\b/i;
const CONFLICTS = /\b(conflicts?|rebase|merge (in )?(main|master|the (latest|newest)))\b/i;
const TALKS = /\b((the|these|those|their|all|each|every|open|my|review) (open |review )?(comments?|suggestions?|conversations?|remarks)|feedback|(the|my) (reviewers?|maintainers?)|reviewers|maintainers|was asked|(asked|asks) (for|me)|requested|suggested)\b/i;

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const names = (words: string, name: string): boolean => name.length > 1 && new RegExp(`(^|[^\\w-])@?${escape(name)}(?![\\w-])`, "i").test(words);

/** What these words are about. Someone's name brings only what they said. */
export function pickAttachments(words: string, { checks, conflict, talks }: Offer): Attachment[] {
  const said = words.trim();
  if (said === "") return [];
  const all = EVERYTHING.test(said);
  const named = talks.filter((t) => t.people.some((p) => names(said, p)) || (t.path !== undefined && names(said, t.path.split("/").pop()!)));
  return fitting(words, [
    all || CHECKS.test(said) ? checks : null,
    all || CONFLICTS.test(said) ? conflict : null,
    ...(named.length > 0 ? named : all || TALKS.test(said) ? talks : []).map((t) => t.attachment),
  ]);
}

const HARD = /\b(refactor\w*|redesign\w*|rewrite|architecture|migrat(e|ion)|security|vulnerabilit(y|ies)|race conditions?|deadlocks?|memory leaks?|concurren(t|cy))\b/i;
const LOOKUP = /^(please |can you |could you )*(explain|describe|summari[sz]e|tell me|show me|what (is|are|does|do)|where|which|who|when)\b/i;
const JUDGING = /\b(wrong|bugs?|risks?|miss(ed|ing)?|review(er)?|better|problems?|break\w*)\b/i;
const SHORT = 160;

/** Another model than the usual one, when the words clearly call for it. */
export function pickModel(words: string, mode: RunMode, attached: readonly Attachment[]): RunModel | undefined {
  const said = words.trim();
  if (mode === "change") return HARD.test(said) || attached.some((a) => a.id === "conflict") ? "stronger" : undefined;
  return attached.length === 0 && said.length <= SHORT && LOOKUP.test(said) && !HARD.test(said) && !JUDGING.test(said) ? "faster" : undefined;
}

/** What was picked for the user, in one line. */
export function saidPicks(mode: RunMode, model: RunModel | undefined, ai = "Claude"): string {
  const does = mode === "ask" ? `${ai} only reads and answers` : `${ai} changes the code, and you read it before anything is pushed`;
  return `${does}${model === "faster" ? ", with a lighter model because this is a quick question" : model === "stronger" ? ", with a stronger model because this is a hard one" : ""}.`;
}

/** Something Claude can work on. */
export interface Work {
  kind: "mine" | "review" | "issue";
  id: string;
  owner: string;
  repo: string;
  number?: number;
  /** The key of a Jira ticket, in place of a number. */
  ticket?: string;
  title: string;
}

export const workLabel = ({ repo, number, ticket }: Pick<Work, "repo" | "number" | "ticket">): string => `${repo} ${ticket ?? `#${number}`}`;

/** The one the words name, by "#214", a ticket's key or the project. The first match wins, so the most urgent goes first. */
export function workIn(words: string, works: readonly Work[]): Work | null {
  const numbers = [...words.matchAll(/#(\d{1,9})\b/g)].map((m) => Number(m[1]));
  const byNumber = works.filter((w) => w.number !== undefined && numbers.includes(w.number));
  const byTicket = works.filter((w) => w.ticket !== undefined && names(words, w.ticket));
  const byRepo = works.filter((w) => names(words, w.repo));
  return byNumber.find((w) => byRepo.includes(w)) ?? byNumber[0] ?? byTicket[0] ?? byRepo[0] ?? null;
}

export const filterWorks = (works: readonly Work[], query: string): Work[] => {
  const parts = query.toLowerCase().split(/\s+/).filter(Boolean);
  return works.filter((w) => parts.every((part) => `${w.title} ${w.owner}/${workLabel(w)}`.toLowerCase().includes(part)));
};
