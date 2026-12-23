// The Supabase side of HistoryStore. Deno only. Every query filters by user id.
import type { HistoryStore } from "./history.ts";
import { ACTIVE } from "./runs.ts";
import { must, runStore, toRun } from "./runs-store.ts";
import type { admin } from "./server.ts";

const MOST = 200;

export function historyStore(db: ReturnType<typeof admin>): HistoryStore {
  const rows = () => db.from("runs");
  const newest = { ascending: false };
  return {
    get: runStore(db).get,
    async active(userId) {
      return (must(await rows().select().eq("user_id", userId).in("state", [...ACTIVE]).order("created_at", newest).limit(MOST)) ?? []).map(toRun);
    },
    async ended(userId, { before, mode, limit }) {
      let query = rows().select().eq("user_id", userId).not("state", "in", `(${ACTIVE.join(",")})`);
      if (mode) query = query.eq("mode", mode);
      if (before) query = query.lt("created_at", before);
      return (must(await query.order("created_at", newest).limit(limit)) ?? []).map(toRun);
    },
    async since(userId, from) {
      const found = must(await rows().select("mode, state, staged_sha").eq("user_id", userId).gte("created_at", from)) ?? [];
      return found.map((r) => ({ mode: r.mode, state: r.state, stagedSha: r.staged_sha }));
    },
    async followers(userId, id) {
      return (must(await rows().select().eq("user_id", userId).eq("follows", id).eq("mode", "change")) ?? []).map(toRun);
    },
    async earlier(userId, id, most) {
      return ((must(await db.rpc("earlier_runs", { of_user: userId, from_run: id, most })) ?? []) as Record<string, any>[]).map(toRun);
    },
    async remove(userId, id, state) {
      const gone = must(await rows().delete().eq("user_id", userId).eq("id", id).eq("state", state).select("id"));
      if (!gone?.length) return false;
      must(await rows().update({ follows: null }).eq("user_id", userId).eq("follows", id));
      return true;
    },
  };
}
