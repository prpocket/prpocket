// The Supabase side of RunStore. Deno only. The service role skips row-level
// security, so every query here filters by user id.
import { ACTIVE, type RunRow, type RunStore } from "./runs.ts";
import type { admin } from "./server.ts";

const must = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
  if (error) throw new Error(`database: ${error.message}`);
  return data;
};

const toRun = (r: Record<string, any>): RunRow => ({
  id: r.id,
  prId: r.pr_id,
  requestKey: r.request_key,
  instruction: r.instruction,
  handle: r.handle,
  state: r.state,
  stagedSha: r.staged_sha,
  reason: r.reason,
  logUrl: r.log_url,
  createdAt: r.created_at,
});

export function runStore(db: ReturnType<typeof admin>): RunStore {
  const rows = () => db.from("runs");
  const one = (r: Record<string, any> | null) => r && toRun(r);
  return {
    async create(userId, run) {
      const { error } = await rows().insert({
        id: run.id, user_id: userId, pr_id: run.prId, request_key: run.requestKey,
        instruction: run.instruction, state: "queued", created_at: run.createdAt,
      });
      if (!error) return "created";
      if (error.code !== "23505") throw new Error(`database: ${error.message}`);
      return error.message.includes("runs_one_active") ? "active" : "duplicate";
    },
    async byRequestKey(userId, key) {
      return one(must(await rows().select().eq("user_id", userId).eq("request_key", key).maybeSingle()));
    },
    async get(userId, id) {
      return one(must(await rows().select().eq("user_id", userId).eq("id", id).maybeSingle()));
    },
    async update(userId, id, p) {
      // Fields left undefined are not sent, so they keep their value.
      must(
        await rows()
          .update({ handle: p.handle, state: p.state, staged_sha: p.stagedSha, reason: p.reason, log_url: p.logUrl })
          .eq("user_id", userId)
          .eq("id", id)
          // A finished run never changes, so a late status check can't revive it.
          .in("state", [...ACTIVE]),
      );
    },
    async latestFor(userId, prId) {
      const query = rows().select().eq("user_id", userId).eq("pr_id", prId).order("created_at", { ascending: false });
      return one(must(await query.limit(1).maybeSingle()));
    },
    async activeFor(userId, prIds) {
      if (!prIds.length) return [];
      const data = must(await rows().select().eq("user_id", userId).in("pr_id", prIds).in("state", [...ACTIVE]));
      return (data ?? []).map(toRun);
    },
  };
}
