// The Supabase side of NewsStore. Deno only. Every query filters by user id.
import type { NewsRow, NewsStore } from "./news.ts";
import { must } from "./runs-store.ts";
import type { admin } from "./server.ts";

const toNews = (r: Record<string, any>): NewsRow => ({
  id: r.id, kind: r.kind, prId: r.pr_id, runId: r.run_id, teamId: r.team_id ?? null, agent: r.agent, about: r.about, at: r.at, read: r.read, open: r.open,
});

export function newsStore(db: ReturnType<typeof admin>): NewsStore {
  return {
    async add(userId, entries) {
      must(
        await db.from("news").upsert(
          entries.map((e) => ({ user_id: userId, key: e.key, kind: e.kind, pr_id: e.prId, run_id: e.runId, ...(e.teamId ? { team_id: e.teamId } : {}), agent: e.agent, about: e.about, at: e.at })),
          { onConflict: "user_id,key", ignoreDuplicates: true },
        ),
      );
    },
    async page(userId, before, onlyUnread, limit) {
      const page = must(await db.rpc("news_page", { of_user: userId, before_at: before?.at ?? null, before_id: before?.id ?? null, only_unread: onlyUnread, most: limit }));
      return { rows: (page?.items ?? []).map(toNews), unread: page?.unread ?? 0 };
    },
    async mark(userId, which, as, at) {
      const to = as === "unread" ? { read_at: null } : as === "read" ? { read_at: at } : { read_at: at, done_at: at };
      const all = db.from("news").update(to).eq("user_id", userId).is("done_at", null);
      // What was read keeps its time.
      const rows = as === "read" ? all.is("read_at", null) : all;
      must(
        await ("ids" in which ? rows.in("id", which.ids)
        : "runId" in which ? rows.eq("run_id", which.runId)
        : "teamId" in which ? rows.eq("team_id", which.teamId)
        : "prId" in which ? rows.eq("pr_id", which.prId).is("run_id", null)
        : rows.lte("at", which.until)),
      );
    },
  };
}
