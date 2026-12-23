// Taking part in a review conversation: answering it, and marking it as settled.
import type { Conversation } from "../../../packages/github/src/conversations.ts";
import { GitHubError, type GitHubRest } from "../../../packages/github/src/index.ts";
import { ApiError } from "./errors.ts";
import { type InboxStore, type PrRow, storedPr, type User } from "./inbox.ts";
import { refusal } from "./triage.ts";

export const MAX_REPLY = 10_000;

type Store = Pick<InboxStore, "getRow">;
export type ConversationGitHub = Pick<GitHubRest, "getThread" | "replyToComment" | "setResolved">;
/** The pull request's id with us, and the conversation's id on GitHub. */
interface Target {
  id: string;
  thread: string;
}

/** The conversation, only when it is on this pull request of the user's. */
async function find(store: Store, github: () => Promise<ConversationGitHub>, user: User, { id, thread }: Target): Promise<{ row: PrRow; client: ConversationGitHub; name: string; found: Conversation }> {
  const row = await storedPr({ store }, user, id);
  let name = "";
  try {
    name = decodeURIComponent(thread);
  } catch {
    // Not an id then.
  }
  const client = await github();
  const found = /^[\w=+/-]{1,200}$/.test(name) ? await client.getThread(row, name) : null;
  if (!found) throw new ApiError("not_found", "This conversation is not on the pull request anymore.");
  return { row, client, name, found };
}

/** Posts a reply as the user. */
export async function replyToConversation(store: Store, github: () => Promise<ConversationGitHub>, user: User, target: Target, input: { body?: unknown } | null): Promise<{ url: string }> {
  const body = typeof input?.body === "string" ? input.body.trim() : "";
  if (!body) throw new ApiError("invalid_request", "Write your reply first.");
  if (body.length > MAX_REPLY) throw new ApiError("invalid_request", `Keep it under ${MAX_REPLY} characters.`);
  const { row, client, found } = await find(store, github, user, target);
  if (!found.canReply || !found.comment) throw new ApiError("invalid_request", "GitHub doesn't let you reply here. The conversation may be locked.");
  try {
    return { url: await client.replyToComment(row, found.comment.slice("rc".length), body) };
  } catch (error) {
    if (error instanceof GitHubError && error.status === 422 && !error.rateLimited) {
      console.error("reply refused:", error.message);
      throw new ApiError("invalid_request", "GitHub didn't accept this reply. If you started a review on GitHub, finish it there first.");
    }
    throw refusal(error, row, "reply");
  }
}

export async function resolveConversation(store: Store, github: () => Promise<ConversationGitHub>, user: User, target: Target, input: { resolved?: unknown } | null): Promise<{ resolved: boolean }> {
  const resolved = input?.resolved;
  if (typeof resolved !== "boolean") throw new ApiError("invalid_request", "resolved must be true or false");
  const { row, client, name, found } = await find(store, github, user, target);
  // Someone else was faster.
  if (found.resolved === resolved) return { resolved };
  if (!found.canResolve) throw new ApiError("invalid_request", "GitHub lets only the author of a pull request and the project's team resolve its conversations.");
  try {
    await client.setResolved(name, resolved);
  } catch (error) {
    throw refusal(error, row, resolved ? "resolve conversations" : "reopen conversations");
  }
  return { resolved };
}
