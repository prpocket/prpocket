// Writing on an issue or pull request: title, description, draft, comments and reactions.
// The shapes are copied from docs/API.md section 3.
import type { Item, Milestone, Question } from "./manage.ts";
import type { PrThread, ProjectRef } from "./types.ts";

export interface ItemText {
  title: string;
  body: string;
}

type Call = (path: string, method: "GET" | "POST", payload?: unknown) => Promise<unknown>;

/** Each names an issue or pull request by its project and number. */
export interface EditSource {
  /** The whole text: a page only has the first part of a long description. */
  getText(project: ProjectRef, number: number): Promise<ItemText>;
  /** Refused when it is no longer `was`, so nobody's change is lost. */
  setText(project: ProjectRef, number: number, text: ItemText, was: ItemText): Promise<ItemText>;
  setDraft(project: ProjectRef, number: number, draft: boolean): Promise<void>;
  postComment(project: ProjectRef, number: number, body: string): Promise<void>;
  editComment(project: ProjectRef, number: number, comment: string, body: string): Promise<void>;
  deleteComment(project: ProjectRef, number: number, comment: string): Promise<void>;
  react(project: ProjectRef, number: number, comment: string, content: Reaction, on: boolean): Promise<void>;
  setLocked(project: ProjectRef, number: number, locked: boolean): Promise<void>;
  getMilestones(project: ProjectRef, number: number): Promise<Milestone[]>;
  setMilestone(project: ProjectRef, number: number, milestone: number | null): Promise<Milestone | null>;
}

export function editCalls(call: Call, projectPath: (project: ProjectRef, rest: string) => string, unexpected: () => Error): EditSource {
  const send = (project: ProjectRef, rest: string, payload: unknown) => call(projectPath(project, rest), "POST", payload);
  const text = (answer: unknown): ItemText => {
    const found = answer as Partial<ItemText> | null;
    if (typeof found?.title !== "string" || typeof found.body !== "string") throw unexpected();
    return { title: found.title, body: found.body };
  };
  const done = async (answer: Promise<unknown>, key: string, value: unknown) => {
    if (((await answer) as Record<string, unknown> | null)?.[key] !== value) throw unexpected();
  };
  return {
    getText: async (project, number) => text(await call(projectPath(project, `/text/${number}`), "GET")),
    setText: async (project, number, next, was) => text(await send(project, `/text/${number}`, { ...next, was })),
    setDraft: (project, number, draft) => done(send(project, `/draft/${number}`, { draft }), "draft", draft),
    async postComment(project, number, body) {
      await send(project, `/comments/${number}`, { body });
    },
    editComment: (project, number, comment, body) => done(send(project, `/comment/${number}`, { comment, body }), "deleted", false),
    deleteComment: (project, number, comment) => done(send(project, `/comment/${number}`, { comment, delete: true }), "deleted", true),
    react: (project, number, comment, content, on) => done(send(project, `/reactions/${number}`, { comment, content, on }), "on", on),
    setLocked: (project, number, locked) => done(send(project, `/lock/${number}`, { locked }), "locked", locked),
    async getMilestones(project, number) {
      const found = (await call(projectPath(project, `/milestones/${number}`), "GET")) as { milestones: Milestone[] } | null;
      if (!Array.isArray(found?.milestones)) throw unexpected();
      return found.milestones;
    },
    async setMilestone(project, number, milestone) {
      const answer = (await send(project, `/milestones/${number}`, { milestone })) as { milestone: Milestone | null } | null;
      if ((answer?.milestone?.number ?? null) !== milestone) throw unexpected();
      return answer!.milestone;
    },
  };
}

export const REACTION: Record<Reaction, { emoji: string; name: string }> = {
  "+1": { emoji: "👍", name: "Thumbs up" },
  "-1": { emoji: "👎", name: "Thumbs down" },
  laugh: { emoji: "😄", name: "Laugh" },
  hooray: { emoji: "🎉", name: "Hooray" },
  confused: { emoji: "😕", name: "Confused" },
  heart: { emoji: "❤️", name: "Heart" },
  rocket: { emoji: "🚀", name: "Rocket" },
  eyes: { emoji: "👀", name: "Eyes" },
};
export type Reaction = "+1" | "-1" | "laugh" | "hooray" | "confused" | "heart" | "rocket" | "eyes";

/** The threads with one reaction more or less on a comment. */
export const withReaction = (threads: readonly PrThread[], id: string, content: Reaction, by: 1 | -1): PrThread[] =>
  threads.map((t) => (t.id === id ? { ...t, reactions: { ...t.reactions, [content]: Math.max(0, (t.reactions?.[content] ?? 0) + by) } } : t));

/** The backend's limit. It also shortens comments to this, so a longer one can't be changed here. */
export const MAX_COMMENT = 10_000;

/** A comment on GitHub, and not a review or one that is still on its way. */
export const isComment = ({ id }: Pick<PrThread, "id">): boolean => /^(rc|c)\d+$/.test(id);

/** Whether the user wrote it and can rewrite or delete it here. */
export const isOwn = (comment: PrThread, login: string | null): boolean => login !== null && isComment(comment) && comment.author.toLowerCase() === login.toLowerCase();

/** The text a page has, when that is all of it. A longer description reaches the page cut off. */
export const wholeText = ({ title, body }: Partial<ItemText>): ItemText | null => (title !== undefined && body !== undefined && body.length < MAX_COMMENT ? { title, body } : null);

const lines = (text: string) => text.replace(/\r\n/g, "\n");
export const sameText = (a: ItemText, b: ItemText): boolean => a.title === b.title && lines(a.body) === lines(b.body);

const MAX_QUOTE = 600;
/** Starts an answer to a general comment, which GitHub has no other way to point at. */
export function quote({ author, body }: Pick<PrThread, "author" | "body">, words: string): string {
  const said = body.length > MAX_QUOTE ? `${body.slice(0, MAX_QUOTE).trimEnd()}…` : body;
  const start = [`@${author.replace(/\[bot\]$/, "")} wrote:`, ...said.split("\n")].map((line) => `> ${line}`.trimEnd()).join("\n");
  return `${words.trim() ? `${words.trimEnd()}\n\n` : ""}${start}\n\n`;
}

export function draftQuestion(draft: boolean, { owner, repo, number }: Item): Question {
  const where = `${owner}/${repo}`;
  return draft
    ? { title: `Turn #${number} into a draft?`, message: `Everyone sees in ${where} that you are still working on it. Nobody can merge it until you mark it as ready.`, action: "Make it a draft" }
    : { title: `Mark #${number} as ready?`, message: `This tells the reviewers in ${where} that they can start.`, action: "Ready for review" };
}

export function lockQuestion(locked: boolean, { owner, repo, number }: Item): Question {
  const where = `${owner}/${repo}`;
  return locked
    ? { title: `Lock the conversation on #${number}?`, message: `Only the team of ${where} can comment until you unlock it.`, action: "Lock" }
    : { title: `Unlock the conversation on #${number}?`, message: `Everyone can comment in ${where} again.`, action: "Unlock" };
}
