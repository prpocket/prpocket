// The Supabase side of InboxStore. Deno only. The service role skips row-level
// security, so every query here filters by user id.
import type { InboxStore, PrRow } from "./inbox.ts";
import type { admin } from "./server.ts";

const must = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
  if (error) throw new Error(`database: ${error.message}`);
  return data;
};

const toRow = (r: Record<string, any>): PrRow => ({
  id: r.id,
  owner: r.owner,
  repo: r.repo,
  number: r.number,
  title: r.title,
  url: r.url,
  role: r.role,
  author: r.author,
  updatedAt: r.updated_at,
  facts: r.facts,
  factsUpdatedAt: r.facts_updated_at,
  checkedAt: r.checked_at,
  visitedAt: r.visited_at,
  muted: r.muted,
  unmutedAt: r.unmuted_at,
});

const SYNCED = { author: "synced_at", reviewer: "reviews_synced_at" } as const;

export function inboxStore(db: ReturnType<typeof admin>): InboxStore {
  const rows = () => db.from("pull_requests");
  return {
    async claimSync(userId, now, gapMs) {
      must(await db.from("inbox_syncs").upsert({ user_id: userId }, { onConflict: "user_id", ignoreDuplicates: true }));
      // One conditional update, so two requests can't both claim.
      const claimed = must(
        await db.from("inbox_syncs")
          .update({ attempted_at: new Date(now).toISOString() })
          .eq("user_id", userId)
          .lte("attempted_at", new Date(now - gapMs).toISOString())
          .select("user_id"),
      );
      if (claimed?.length) return { ok: true };
      const last = must(await db.from("inbox_syncs").select("attempted_at").eq("user_id", userId).single());
      const wait = Math.ceil((Date.parse(last!.attempted_at) + gapMs - now) / 1000);
      return { ok: false, retryAfter: Math.max(1, wait) };
    },
    async finishSync(userId, syncedAt, roles) {
      must(await db.from("inbox_syncs").update(Object.fromEntries(roles.map((role) => [SYNCED[role], syncedAt]))).eq("user_id", userId));
    },
    async getSyncedAt(userId, role) {
      const row = must(await db.from("inbox_syncs").select("synced_at, reviews_synced_at").eq("user_id", userId).maybeSingle());
      return row?.[SYNCED[role]] ?? null;
    },
    async listRows(userId) {
      return (must(await rows().select().eq("user_id", userId)) ?? []).map(toRow);
    },
    async pageRows(userId, role, after, limit) {
      let query = rows().select().eq("user_id", userId).eq("role", role).is("visited_at", null);
      if (after) {
        // Both values were checked by the caller.
        const at = `"${after.updatedAt}"`;
        query = query.or(`updated_at.lt.${at},and(updated_at.eq.${at},id.gt.${after.id})`);
      }
      const data = must(await query.order("updated_at", { ascending: false }).order("id").limit(limit));
      return (data ?? []).map(toRow);
    },
    async getRow(userId, id) {
      const row = must(await rows().select().eq("user_id", userId).eq("id", id).maybeSingle());
      return row && toRow(row);
    },
    async savePulls(userId, role, pulls) {
      if (!pulls.length) return;
      must(
        await rows().upsert(
          pulls.map((p) => ({
            user_id: userId, owner: p.owner, repo: p.repo, number: p.number,
            title: p.title, url: p.url, updated_at: p.updatedAt, role, author: p.author ?? null, visited_at: null,
          })),
          { onConflict: "user_id,owner,repo,number" },
        ),
      );
    },
    async saveFacts(userId, id, u) {
      // Fields left undefined are not sent, so they keep their value.
      must(
        await rows()
          .update({
            title: u.title, url: u.url, updated_at: u.updatedAt,
            facts: u.facts, facts_updated_at: u.factsUpdatedAt, checked_at: u.checkedAt,
          })
          .eq("user_id", userId)
          .eq("id", id),
      );
    },
    async touch(userId, ids, checkedAt) {
      must(await rows().update({ checked_at: checkedAt }).eq("user_id", userId).in("id", ids));
    },
    async deleteRows(userId, ids) {
      // The ids go in the address, which has a length limit.
      for (let i = 0; i < ids.length; i += 100) {
        must(await rows().delete().eq("user_id", userId).in("id", ids.slice(i, i + 100)));
      }
    },
  };
}
