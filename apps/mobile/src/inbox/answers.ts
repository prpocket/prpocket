// After a push: which review conversations the change was about, and answering them in one go.
import { ApiError } from "./http.ts";
import { type Attachment, attachComment, readable } from "./logic.ts";
import { explain } from "./manage.ts";
import { attachConversation, type Conversation, groupComments, shortName } from "./review.ts";
import type { PrDetail, PrSource, RunView } from "./types.ts";
import { dropHidden, showHidden } from "./visible.ts";

export interface Answer {
  thread: string;
  path: string;
  line?: number;
  author: string;
  quote: string;
  url: string;
  canResolve: boolean;
  /** The AI's report seems to say that this one isn't done. */
  undone: boolean;
}

/** What the user is about to send to one conversation, and what came of it. */
export interface Draft {
  on: boolean;
  words: string;
  resolve: boolean;
  /** The reply is on GitHub, so it is never sent again. */
  replied?: boolean;
  done?: boolean;
  error?: string;
}

/** Whether an instruction may quote a conversation, to not read the pull request for nothing. */
export const quotesSomething = (instruction: string): boolean => /(^|\n\n)Review (comment from|conversation on) /.test(instruction);

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every way a conversation may have been quoted. It can have more replies by now, and its line moves with a push. */
function quotesOf(conversation: Conversation): RegExp[] {
  const { comments } = conversation;
  const whole = comments.map((_, i) => attachConversation({ ...conversation, line: undefined, comments: comments.slice(0, i + 1) }));
  const single = comments.map((c): Attachment | null => (readable(c.body) ? attachComment({ ...c, line: undefined }) : null));
  const texts = [...whole, ...single].flatMap((a) => (a ? [dropHidden(a.text).trim()] : []));
  return [...new Set(texts)].map((text) => {
    const end = text.indexOf(":\n");
    return new RegExp(`(^|\\n\\n)${escaped(text.slice(0, end))}(?: line \\d+)?${escaped(text.slice(end))}(?=\\n\\n|$)`, "g");
  });
}

/** The conversations an instruction quotes word for word. One that can't be told from another is left out. */
export function quoted(instruction: string, conversations: readonly Conversation[]): Conversation[] {
  const matches = conversations
    .filter((c) => c.path !== undefined)
    .flatMap((of) => quotesOf(of).flatMap((quote) => [...instruction.matchAll(quote)].map((m) => ({ of, start: m.index + m[1].length, end: m.index + m[0].length }))))
    .sort((a, b) => a.start - b.start || b.end - a.end);
  const found = new Set<Conversation>();
  let end = -1;
  for (const match of matches) {
    // Inside a longer quote: a part of that one.
    if (match.start < end) continue;
    end = match.end;
    if (!matches.some((m) => m.of !== match.of && m.start === match.start && m.end === match.end)) found.add(match.of);
  }
  return conversations.filter((c) => found.has(c));
}

const wordsIn = (text: string): Set<string> => new Set(text.toLowerCase().match(/[\p{L}\p{N}_]{4,}/gu) ?? []);

const leftOf = (runs: readonly Pick<RunView, "report">[]) => runs.flatMap((r) => r.report?.items ?? []).filter((i) => i.status !== "done");

/** Whether something the report lists as not (or partly) done names the file, or says much the same as the conversation. */
function isUndone({ path = "", comments }: Conversation, runs: readonly Pick<RunView, "report">[]): boolean {
  const said = wordsIn(comments.map((c) => c.body).join("\n"));
  const file = path.split("/").pop()!.toLowerCase();
  return leftOf(runs).some(({ text }) => {
    if (text.toLowerCase().includes(file)) return true;
    const words = [...wordsIn(text)];
    return words.length > 0 && words.filter((w) => said.has(w)).length * 2 >= words.length;
  });
}

export const saysUndone = (runs: readonly Pick<RunView, "report">[]): boolean => leftOf(runs).length > 0;

/** Still open conversations that a pushed change was about. `runs`: the pushed one, then the earlier ones it builds on. */
export function toAnswer(runs: readonly Pick<RunView, "instruction" | "report" | "createdAt">[], pr: Pick<PrDetail, "threads">, login: string): Answer[] {
  const all = groupComments(pr.threads);
  const about = new Set(runs.flatMap((r) => quoted(r.instruction, all)));
  const since = Date.parse(runs[0].createdAt);
  const answered = (c: Conversation) => c.comments.some((t) => t.author.toLowerCase() === login.toLowerCase() && Date.parse(t.at) > since);
  return all.flatMap((c) => {
    if (!about.has(c) || !c.thread || !c.path || !c.canReply || c.resolved !== false || answered(c)) return [];
    const [first] = c.comments;
    return [{ thread: c.thread, path: c.path, line: c.line, author: shortName(first.author), quote: readable(first.body), url: c.comments[c.comments.length - 1].url, canResolve: c.canResolve, undone: isUndone(c, runs) }];
  });
}

/** `sha`: the pushed commit, when it is known. */
export const draftFor = ({ undone, canResolve }: Pick<Answer, "undone" | "canResolve">, sha?: string): Draft => ({
  on: !undone,
  words: sha ? `Done in ${sha.slice(0, 7)}.` : "Done.",
  resolve: canResolve,
});

/** Ticked, and not sent yet. */
export const isReady = (d: Draft): boolean => d.on && !d.done;

export function confirmAnswers(drafts: readonly Draft[], { owner, repo, number }: Pick<PrDetail, "owner" | "repo" | "number">) {
  const replies = drafts.filter((d) => !d.replied).length;
  const settled = drafts.filter((d) => d.resolve).length;
  const place = `${showHidden(`${owner}/${repo}`)} #${number}`;
  const also = settled === 0 ? "" : settled === drafts.length ? ` ${settled === 1 ? "The conversation is" : "The conversations are"} also marked as resolved.` : ` ${settled} of them ${settled === 1 ? "is" : "are"} also marked as resolved.`;
  return replies === 0
    ? { title: `Resolve ${conversations(settled)}?`, message: `Everyone will see on ${place} that ${settled === 1 ? "it is" : "they are"} settled.`, action: "Resolve" }
    : { title: `Reply to ${conversations(drafts.length)}?`, message: `This goes to ${place}, posted as you. Everyone who can see it can read it.${also}`, action: "Post" };
}

export const conversations = (n: number): string => `${n} ${n === 1 ? "conversation" : "conversations"}`;

/** Sends one reply, and then resolves its conversation. What was posted before is not posted again. */
async function sendAnswer(source: Pick<PrSource, "replyTo" | "setResolved">, prId: string, thread: string, draft: Draft): Promise<{ draft: Draft; problem?: unknown }> {
  let now: Draft = { ...draft, error: undefined };
  try {
    if (!now.replied) await source.replyTo(prId, thread, now.words.trim());
    now = { ...now, replied: true };
    if (now.resolve) await source.setResolved(prId, thread, true);
    return { draft: { ...now, done: true } };
  } catch (problem) {
    const reason = explain(problem, true);
    // It may be there all the same. Sending it again has to be the user's own choice.
    if (!now.replied) return { draft: { ...now, on: !isUnclear(problem), error: reason }, problem };
    return { draft: { ...now, error: `Your reply is posted, but the conversation is not resolved. ${reason}` }, problem };
  }
}

/** Whether a write may have worked although it failed. */
export const isUnclear = (problem: unknown): boolean => !(problem instanceof ApiError) || problem.code === "network" || problem.status >= 500;

/** Problems that the next conversation would have too. */
const STOPS = ["unauthenticated", "rate_limited", "network", "setup_incomplete"];

/** Sends them one after the other, and says after each how it went. Nothing is tried twice. */
export async function sendAnswers(
  source: Pick<PrSource, "replyTo" | "setResolved">,
  prId: string,
  list: readonly { thread: string; draft: Draft }[],
  onSent: (thread: string, draft: Draft, problem?: unknown) => void,
): Promise<void> {
  for (const { thread, draft } of list) {
    const { draft: next, problem } = await sendAnswer(source, prId, thread, draft);
    onSent(thread, next, problem);
    if (problem instanceof ApiError && STOPS.includes(problem.code)) return;
  }
}
