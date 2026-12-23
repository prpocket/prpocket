// Which review conversations are settled, and what the user may do in them. GitHub's
// REST API has the comments but not this, so it is read through GraphQL and joined here.
import type { PullComment } from "./index.ts";

export interface Conversation {
  /** Its first comment's id, in the form PullComment uses. Null when GitHub gave none. */
  comment: string | null;
  resolved: boolean;
  outdated: boolean;
  /** Its own id, for replying and resolving. */
  thread?: string;
  canReply?: boolean;
  /** Whether the user may resolve it, or open it again when it is resolved. */
  canResolve?: boolean;
}

const THREAD = "id isResolved isOutdated viewerCanReply viewerCanResolve viewerCanUnresolve comments(first: 1) { nodes { databaseId fullDatabaseId state } }";

export const CONVERSATIONS_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    viewerPermission
    pullRequest(number: $number) {
      reviewThreads(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { ${THREAD} }
      }
    }
  }
}`;

/** One conversation, and the pull request it is really on. */
export const THREAD_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $thread: ID!) {
  repository(owner: $owner, name: $repo) { pullRequest(number: $number) { id } }
  node(id: $thread) { ... on PullRequestReviewThread { ${THREAD} pullRequest { id } } }
}`;

export const RESOLVE = "mutation($thread: ID!) { resolveReviewThread(input: { threadId: $thread }) { clientMutationId } }";
export const UNRESOLVE = "mutation($thread: ID!) { unresolveReviewThread(input: { threadId: $thread }) { clientMutationId } }";

/** What THREAD_QUERY found. Null when there is no such conversation, or it is on another pull request. */
export function toThread(data: unknown): Conversation | null {
  const { repository, node } = (data ?? {}) as {
    repository?: { pullRequest?: { id?: unknown } | null } | null;
    node?: { pullRequest?: { id?: unknown } } | null;
  };
  const pull = repository?.pullRequest?.id;
  return node && typeof pull === "string" && node.pullRequest?.id === pull ? toConversation(node) : null;
}

/** One entry of `reviewThreads`. Null for the user's own draft, which nobody else can see yet. */
export function toConversation(node: unknown): Conversation | null {
  const { id: thread, isResolved, isOutdated, viewerCanReply, viewerCanResolve, viewerCanUnresolve, comments } = node as {
    id?: unknown;
    viewerCanReply?: unknown;
    viewerCanResolve?: unknown;
    viewerCanUnresolve?: unknown;
    isResolved?: unknown;
    isOutdated?: unknown;
    comments?: { nodes?: { databaseId?: unknown; fullDatabaseId?: unknown; state?: unknown }[] };
  };
  const first = comments?.nodes?.[0];
  if (first?.state === "PENDING") return null;
  const id = first?.fullDatabaseId ?? first?.databaseId;
  return {
    comment: id ? `rc${String(id)}` : null,
    resolved: isResolved === true,
    outdated: isOutdated === true,
    ...(typeof thread === "string"
      ? { thread, canReply: viewerCanReply === true, canResolve: (isResolved === true ? viewerCanUnresolve : viewerCanResolve) === true }
      : {}),
  };
}

/** Adds what is known about each inline comment's conversation. The rest is left as it is. */
export function markConversations(comments: readonly PullComment[], found: readonly Conversation[]): PullComment[] {
  // When a conversation's first comment was deleted, its replies still name it,
  // while GraphQL starts at the first reply. So go through that comment's own conversation.
  const conversationOf = new Map(comments.map((c) => [c.id, c.conversation]));
  const known = new Map(found.flatMap((f) => (f.comment ? [[conversationOf.get(f.comment) ?? f.comment, f] as const] : [])));
  return comments.map((c) => {
    const match = c.conversation === undefined ? undefined : known.get(c.conversation);
    if (!match) return c;
    const { comment: _, ...facts } = match;
    return { ...c, ...facts };
  });
}
