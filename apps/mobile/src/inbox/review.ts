// Reading and reviewing a pull request: conversations, the checkup, and what a review says before it is posted.
import { countComments } from "./draft.ts";
import { type Attachment, buildInstruction, MAX_INSTRUCTION, readable } from "./logic.ts";
import type { CheckupItem, PrFiles, PrSummary, PrThread, ReviewEvent } from "./types.ts";
import { showHidden } from "./visible.ts";

/** Comments that belong together on one line of code, or a single general comment. */
export interface Conversation {
  id: string;
  path?: string;
  line?: number;
  /** Oldest first. */
  comments: PrThread[];
  /** Missing when GitHub did not say, and for general comments. */
  resolved?: boolean;
  outdated: boolean;
  /** Its id on GitHub, when the backend sent it. */
  thread?: string;
  canReply: boolean;
  canResolve: boolean;
}

const latest = (c: Conversation): number => Date.parse(c.comments[c.comments.length - 1].at);

/** One entry per conversation, the most recently active first: that is what needs an answer. */
export function groupComments(threads: readonly PrThread[]): Conversation[] {
  const groups = new Map<string, PrThread[]>();
  for (const thread of [...threads].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    const id = thread.conversation === undefined ? thread.id : `conversation:${thread.conversation}`;
    groups.set(id, [...(groups.get(id) ?? []), thread]);
  }
  return [...groups]
    .map(([id, comments]): Conversation => ({
      id,
      path: comments.find((c) => c.path)?.path,
      line: comments.find((c) => c.line)?.line,
      comments,
      resolved: comments.find((c) => c.resolved !== undefined)?.resolved,
      outdated: comments.some((c) => c.outdated),
      thread: comments.find((c) => c.thread)?.thread,
      canReply: comments.some((c) => c.canReply),
      canResolve: comments.some((c) => c.canResolve),
    }))
    .sort((a, b) => latest(b) - latest(a));
}

/**
 * What may still need something: conversations not known to be resolved, and general comments by other people.
 * Everything, when GitHub said nothing about any conversation: hiding only some would look like an answer.
 */
export function openConversations(all: readonly Conversation[], login: string | null): Conversation[] {
  const inline = all.filter((c) => c.path !== undefined);
  if (inline.length > 0 && inline.every((c) => c.resolved === undefined)) return [...all];
  return all.filter((c) => (c.path !== undefined ? c.resolved !== true : login === null || c.comments[0].author.toLowerCase() !== login.toLowerCase()));
}

export const shortName = (login: string): string => login.replace(/\[bot\]$/, "") || "deleted user";

const MAX_COMMENT = 4_000;

/** A conversation as something Claude can be given. Null when it has no readable text. */
export function attachConversation({ id, path, line, comments }: Conversation): Attachment | null {
  let shortened = false;
  const parts = comments.flatMap((c) => {
    const body = readable(c.body);
    if (!body) return [];
    if (body.length <= MAX_COMMENT) return [{ author: shortName(c.author), body }];
    shortened = true;
    return [{ author: shortName(c.author), body: `${body.slice(0, MAX_COMMENT)}\n[The last ${body.length - MAX_COMMENT} characters of this comment were left out.]` }];
  });
  if (parts.length === 0) return null;
  const where = path ? ` on ${path}${line ? ` line ${line}` : ""}` : "";
  const file = path && `${path.split("/").pop()}${line ? `:${line}` : ""}`;
  return {
    id,
    title: [parts[0].author, file, shortened && "shortened"].filter(Boolean).join(" · "),
    text:
      parts.length === 1
        ? `Review comment from ${parts[0].author}${where}:\n${parts[0].body}`
        : `Review conversation${where}:\n${parts.map((p) => `${p.author} wrote:\n${p.body}`).join("\n\n")}`,
  };
}

/** Characters over the server's limit, or 0 when it fits. */
export const overLimit = (words: string, attachments: readonly Attachment[]): number =>
  Math.max(0, buildInstruction(words, attachments).length - MAX_INSTRUCTION);

const CHECKUP_ORDER: CheckupItem["status"][] = ["warn", "unknown", "ok"];

/** What needs attention first. Does not change the input. */
export const sortCheckup = (items: readonly CheckupItem[]): CheckupItem[] =>
  [...items].sort((a, b) => CHECKUP_ORDER.indexOf(a.status) - CHECKUP_ORDER.indexOf(b.status));

export function checkupSummary(items: readonly CheckupItem[]): string {
  const warnings = items.filter((i) => i.status === "warn").length;
  if (warnings > 0) return `${warnings} ${warnings === 1 ? "thing" : "things"} to check`;
  const unknown = items.filter((i) => i.status !== "ok").length;
  return unknown > 0 ? `No problems found, ${unknown} not checked` : "Follows the project's rules";
}

export const attachCheckup = (item: CheckupItem): Attachment | null =>
  item.ask ? { id: `checkup:${item.id}`, title: item.title, text: item.ask } : null;

export const isWorkflow = (path: string): boolean => path.startsWith(".github/workflows/");

/** What to know before approving. */
export function approvalWarnings({ files, truncated }: Pick<PrFiles, "files" | "truncated">): string[] {
  const workflows = files.filter((f) => isWorkflow(f.path)).map((f) => showHidden(f.path.split("/").pop() ?? ""));
  const more = workflows.length > 3 ? ` and ${workflows.length - 3} more` : "";
  return [
    ...(workflows.length > 0 ? [`This changes what runs automatically in the repository: ${workflows.slice(0, 3).join(", ")}${more}.`] : []),
    ...(truncated ? ["Some changed files are not shown in the app. Read them on GitHub first."] : []),
  ];
}

/** What GitHub refuses without text. Comments on lines are enough for a review that decides nothing. */
export const needsText = (event: ReviewEvent, onLines = 0): boolean => event === "request_changes" || (event === "comment" && onLines === 0);

export const REVIEW_ACTION: Record<ReviewEvent, { label: string; ask: string; done: string }> = {
  approve: { label: "Approve", ask: "Approve", done: "You approved this pull request" },
  request_changes: { label: "Request changes", ask: "Request changes on", done: "You requested changes" },
  comment: { label: "Comment", ask: "Comment on", done: "Your comment is posted" },
};

export function confirmReview(event: ReviewEvent, pr: Pick<PrSummary, "owner" | "repo" | "number" | "title">, files: Pick<PrFiles, "files" | "truncated">, onLines = 0) {
  const what = onLines > 0 ? `Your review and its ${countComments(onLines)} on lines are` : "Your review is";
  return {
    title: `${REVIEW_ACTION[event].ask} ${pr.owner}/${pr.repo} #${pr.number}?`,
    message: [`"${showHidden(pr.title)}"`, ...(event === "approve" ? approvalWarnings(files) : []), `${what} posted publicly on GitHub as you.`].join("\n\n"),
  };
}
