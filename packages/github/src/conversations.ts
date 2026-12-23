// Which review conversations are settled. GitHub's REST API has the comments but
// not this, so it is read through GraphQL and joined here.
import type { PullComment } from "./index.ts";

export interface Conversation {
  /** Its first comment's id, in the form PullComment uses. Null when GitHub gave none. */
  comment: string | null;
  resolved: boolean;
  outdated: boolean;
}

export const CONVERSATIONS_QUERY = `query($owner: String!, $repo: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $repo) {
    viewerPermission
    pullRequest(number: $number) {
      reviewThreads(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { isResolved isOutdated comments(first: 1) { nodes { databaseId fullDatabaseId state } } }
      }
    }
  }
}`;

/** One entry of `reviewThreads`. Null for the user's own draft, which nobody else can see yet. */
export function toConversation(node: unknown): Conversation | null {
  const { isResolved, isOutdated, comments } = node as {
    isResolved?: unknown;
    isOutdated?: unknown;
    comments?: { nodes?: { databaseId?: unknown; fullDatabaseId?: unknown; state?: unknown }[] };
  };
  const first = comments?.nodes?.[0];
  if (first?.state === "PENDING") return null;
  const id = first?.fullDatabaseId ?? first?.databaseId;
  return { comment: id ? `rc${String(id)}` : null, resolved: isResolved === true, outdated: isOutdated === true };
}

/** Adds what is known about each inline comment's conversation. The rest is left as it is. */
export function markConversations(comments: readonly PullComment[], found: readonly Conversation[]): PullComment[] {
  // When a conversation's first comment was deleted, its replies still name it,
  // while GraphQL starts at the first reply. So go through that comment's own conversation.
  const conversationOf = new Map(comments.map((c) => [c.id, c.conversation]));
  const known = new Map(found.flatMap((f) => (f.comment ? [[conversationOf.get(f.comment) ?? f.comment, f] as const] : [])));
  return comments.map((c) => {
    const match = c.conversation === undefined ? undefined : known.get(c.conversation);
    return match ? { ...c, resolved: match.resolved, outdated: match.outdated } : c;
  });
}
