// Writing on an issue or pull request as the user: its title and description, whether it is a
// draft, comments and reactions, and what a maintainer sets besides people and labels.
import type { GitHubRest } from "../../../packages/github/src/index.ts";
import { type ItemText, type Milestone, type Reaction, REACTIONS } from "../../../packages/github/src/manage.ts";
import { ApiError } from "./errors.ts";
import { early, type User } from "./inbox.ts";
import { type Item, read, teamOnly } from "./item.ts";
import { checked, type ProjectRef } from "./projects.ts";
import { MAX_ANSWER, refusal } from "./triage.ts";

export type EditGitHub = Pick<
  GitHubRest,
  "getManaged" | "getText" | "setText" | "setDraft" | "postComment" | "getComment" | "editComment" | "deleteComment" | "react" | "setLocked" | "listMilestones" | "setMilestone"
>;
export interface EditDeps {
  github: () => Promise<EditGitHub>;
}

/** GitHub's own limits. */
const MAX_TITLE = 256;
const MAX_BODY = 65_536;

export const EDIT_ROUTES = { "GET text": "readText", "POST text": "writeText", "POST draft": "draft", "POST comments": "comment", "POST comment": "changeComment", "POST reactions": "react", "POST lock": "lock", "GET milestones": "milestones", "POST milestones": "setMilestone" } as const;
export type EditName = (typeof EDIT_ROUTES)[keyof typeof EDIT_ROUTES];

type Input = Record<string, unknown>;

const flag = (value: unknown, name: string): boolean => {
  if (typeof value !== "boolean") throw new ApiError("invalid_request", `${name} must be true or false`);
  return value;
};

/** GitHub keeps the line endings it was given, and a phone may send others. */
const lines = (text: string): string => text.replace(/\r\n/g, "\n");

async function sent<T>(item: Item, what: string, work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    throw refusal(error, item, what);
  }
}

async function readText(item: Item, text: Promise<ItemText>): Promise<ItemText> {
  if (!item.canEdit) throw new ApiError("invalid_request", "Only its author and the project's team can change this.");
  return text;
}

/** Sends only what is different. `was` is what the user started from: a change somebody made meanwhile is never overwritten. */
async function writeText(github: EditGitHub, item: Item, text: Promise<ItemText>, { title, body, was }: Input): Promise<ItemText> {
  const before = was as Partial<ItemText> | undefined;
  if (typeof title !== "string" || typeof body !== "string" || typeof before?.title !== "string" || typeof before.body !== "string") {
    throw new ApiError("invalid_request", "title, body and was are required");
  }
  if (!title.trim()) throw new ApiError("invalid_request", "Write a title first.");
  if (title.trim().length > MAX_TITLE) throw new ApiError("invalid_request", `Keep the title under ${MAX_TITLE} characters.`);
  if (body.length > MAX_BODY) throw new ApiError("invalid_request", `Keep the description under ${MAX_BODY} characters.`);
  const now = await readText(item, text);
  if (now.title !== before.title || lines(now.body) !== lines(before.body)) {
    throw new ApiError("branch_moved", "Someone changed this while you were writing. Copy your text, then open it again to see the new version.");
  }
  const change = { ...(title.trim() !== now.title ? { title: title.trim() } : {}), ...(lines(body) !== lines(now.body) ? { body } : {}) };
  return Object.keys(change).length === 0 ? now : sent(item, "change this", github.setText(item, item.kind, change));
}

async function setDraft(github: EditGitHub, item: Item, input: Input): Promise<{ draft: boolean }> {
  const draft = flag(input.draft, "draft");
  if (item.kind !== "pull") throw new ApiError("invalid_request", "This is an issue, not a pull request.");
  if (item.draft === draft) return { draft };
  if (!item.canDraft) throw new ApiError("invalid_request", item.state === "open" ? "Only its author and the project's team can change this." : "This pull request is no longer open.");
  await sent(item, draft ? "make it a draft" : "mark it as ready", github.setDraft(item.id, draft));
  return { draft };
}

function words(body: unknown): string {
  const found = typeof body === "string" ? body.trim() : "";
  if (!found) throw new ApiError("invalid_request", "Write your comment first.");
  if (found.length > MAX_ANSWER) throw new ApiError("invalid_request", `Keep it under ${MAX_ANSWER} characters.`);
  return found;
}

async function postComment(github: EditGitHub, item: Item, { body }: Input): Promise<{ url: string }> {
  const text = words(body);
  if (item.locked && !item.canApprove) throw new ApiError("invalid_request", "This conversation is locked, so only the project's team can comment.");
  const { url } = await sent(item, "comment", github.postComment(item, text));
  return { url };
}

interface FoundComment {
  id: string;
  author: string;
  body: string;
}
/** The comment, only when it is on this issue or pull request. */
async function find(github: EditGitHub, { owner, repo, number }: ProjectRef & { number: number }, id: unknown): Promise<FoundComment> {
  const found = typeof id === "string" ? await github.getComment(owner, repo, id) : null;
  if (found?.number !== number) throw new ApiError("not_found", "This comment is not there anymore.");
  return { ...found, id: id as string };
}

/** Rewrites or deletes one of the user's own comments. */
async function changeComment(github: EditGitHub, user: User, item: Item, found: Promise<FoundComment>, input: Input): Promise<{ deleted: boolean }> {
  const deleting = input.delete === true;
  const text = deleting ? "" : words(input.body);
  const { id, author, body } = await found;
  if (author.toLowerCase() !== user.login.toLowerCase()) throw new ApiError("invalid_request", "You can only change your own comments here.");
  // The app was given only the first part of a longer one, so saving that would cut off the rest.
  if (!deleting && body.length > MAX_ANSWER) throw new ApiError("invalid_request", "This comment is too long to change here. Do it on GitHub.");
  const { owner, repo } = item;
  await sent(item, deleting ? "delete comments" : "change comments", deleting ? github.deleteComment(owner, repo, id) : github.editComment(owner, repo, id, text));
  return { deleted: deleting };
}

async function react(github: EditGitHub, item: Item, found: Promise<FoundComment>, { content, on }: Input): Promise<{ on: boolean }> {
  const wanted = flag(on, "on");
  if (!REACTIONS.includes(content as Reaction)) throw new ApiError("invalid_request", `content must be one of ${REACTIONS.join(", ")}`);
  const { id } = await found;
  await sent(item, "react", github.react(item.owner, item.repo, id, content as Reaction, wanted));
  return { on: wanted };
}

async function setLocked(github: EditGitHub, item: Item, input: Input): Promise<{ locked: boolean }> {
  const locked = flag(input.locked, "locked");
  if (item.locked === locked) return { locked };
  if (!item.canApprove) throw teamOnly("lock conversations");
  await sent(item, "lock conversations", github.setLocked(item, locked));
  return { locked };
}

async function setMilestone(github: EditGitHub, item: Item, { milestone }: Input): Promise<{ milestone: Milestone | null }> {
  if (milestone !== null && !(Number.isSafeInteger(milestone) && (milestone as number) > 0)) throw new ApiError("invalid_request", "milestone must be a number or null");
  if (!item.canTriage) throw teamOnly("choose a milestone");
  const wanted = milestone === null ? null : (await github.listMilestones(item.owner, item.repo)).find((m) => m.number === milestone);
  if (wanted === undefined) throw new ApiError("invalid_request", "The project no longer has this milestone open.");
  const now = await sent(item, "choose a milestone", github.setMilestone(item, milestone as number | null));
  if (now !== milestone) throw new ApiError("invalid_request", "GitHub didn't change the milestone. That takes write access to the project.");
  return { milestone: wanted };
}

export async function changeItem(deps: EditDeps, user: User, project: ProjectRef, number: number, name: EditName, body: () => Promise<Input>): Promise<unknown> {
  const github = await deps.github();
  const at = { ...checked(project), number };
  const input = name === "readText" || name === "milestones" ? {} : await body();
  // Read at the same time as the item. Only used once that says the user may see and change it.
  const item = early(read(github, project, number));
  if (name === "readText" || name === "writeText") {
    const text = early(github.getText(at));
    return name === "readText" ? readText(await item, text) : writeText(github, await item, text, input);
  }
  if (name === "changeComment" || name === "react") {
    const found = early(find(github, at, input.comment));
    return name === "react" ? react(github, await item, found, input) : changeComment(github, user, await item, found, input);
  }
  return changeOther(github, await item, name, input);
}

async function changeOther(github: EditGitHub, item: Item, name: Exclude<EditName, "readText" | "writeText" | "changeComment" | "react">, input: Input): Promise<unknown> {
  if (name === "milestones") return { milestones: await github.listMilestones(item.owner, item.repo) };
  if (name === "draft") return setDraft(github, item, input);
  if (name === "comment") return postComment(github, item, input);
  if (name === "lock") return setLocked(github, item, input);
  return setMilestone(github, item, input);
}
