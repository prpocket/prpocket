// The Supabase side of IssueStore. Deno only. Every query filters by user id.
import type { IssueRow, IssueStore } from "./issues.ts";
import type { admin } from "./server.ts";

const must = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
  if (error) throw new Error(`database: ${error.message}`);
  return data;
};

const FIELDS = "id, owner, repo, number, ticket, title, url, branch";
const KEEP_MS = 30 * 86_400_000;

export function issueStore(db: ReturnType<typeof admin>): IssueStore {
  const rows = () => db.from("issues");
  return {
    async get(userId, id) {
      return must(await rows().select(FIELDS).eq("user_id", userId).eq("id", id).maybeSingle()) as IssueRow | null;
    },
    async started(userId) {
      return (must(await rows().select(FIELDS).eq("user_id", userId).not("branch", "is", null).order("visited_at", { ascending: false }).limit(20)) ?? []) as IssueRow[];
    },
    async visit(userId, { owner, repo, number, ticket, title, url }) {
      must(await rows().delete().eq("user_id", userId).is("branch", null).lt("visited_at", new Date(Date.now() - KEEP_MS).toISOString()));
      const row = must(
        await rows()
          .upsert({ user_id: userId, owner, repo, number, ticket: ticket ?? null, title, url, visited_at: new Date().toISOString() }, { onConflict: `user_id,owner,repo,${ticket ? "ticket" : "number"}` })
          .select("id")
          .single(),
      );
      return row!.id;
    },
    async setBranch(userId, id, branch) {
      must(await rows().update({ branch }).eq("user_id", userId).eq("id", id));
    },
    async remove(userId, id) {
      must(await rows().delete().eq("user_id", userId).eq("id", id));
    },
  };
}
