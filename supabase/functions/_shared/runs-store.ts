// The Supabase side of RunStore. Deno only. The service role skips row-level
// security, so every query here filters by user id.
import { ACTIVE, type RunRow, type RunStore, WORKING } from "./runs.ts";
import type { admin } from "./server.ts";

export const must = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
  if (error) throw new Error(`database: ${error.message}`);
  return data;
};

export const toRun = (r: Record<string, any>): RunRow => ({
  id: r.id,
  prId: r.pr_id,
  requestKey: r.request_key,
  instruction: r.instruction,
  handle: r.handle,
  state: r.state,
  stagedSha: r.staged_sha,
  reason: r.reason,
  note: r.note,
  mode: r.mode,
  follows: r.follows,
  model: r.model,
  agent: r.agent ?? null,
  logUrl: r.log_url,
  about: r.about ?? null,
  references: r.reference_count ?? 0,
  teamId: r.team_id ?? null,
  check: r.check_result ?? null,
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
        mode: run.mode, follows: run.follows, about: run.about, model: run.model,
        // Left out for Claude and without pictures, so that this also works on a database without the columns.
        ...(run.agent ? { agent: run.agent } : {}),
        ...(run.references ? { reference_count: run.references } : {}),
        ...(run.teamId ? { team_id: run.teamId } : {}),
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
          .update({ handle: p.handle, state: p.state, staged_sha: p.stagedSha, reason: p.reason, note: p.note, log_url: p.logUrl, check_result: p.check })
          .eq("user_id", userId)
          .eq("id", id)
          // A finished run never changes, so a late status check can't revive it. Nor can one take a change that waits
          // back to work: two may ask GitHub at once, and the slower one still heard that the run goes on.
          .in("state", p.state && WORKING.includes(p.state) ? [...WORKING] : [...ACTIVE]),
      );
    },
    async move(userId, id, from, to) {
      const { data, error } = await rows().update({ state: to }).eq("user_id", userId).eq("id", id).eq("state", from).select("id");
      // Another change is active on this PR by now.
      if (error?.code === "23505") return false;
      return (must({ data, error }) ?? []).length > 0;
    },
    async latestFor(userId, prId, mode) {
      const query = () => rows().select().eq("user_id", userId).eq("pr_id", prId).eq("mode", mode).order("created_at", { ascending: false }).limit(1);
      // An earlier change comes back when its follow-up is given up, so the newest run isn't always the current one.
      return one(must(await query().in("state", [...ACTIVE]).maybeSingle())) ?? one(must(await query().maybeSingle()));
    },
    async asideFor(userId, prId) {
      const found = must(await rows().select().eq("user_id", userId).eq("pr_id", prId).eq("state", "aside").order("created_at", { ascending: false }).limit(1));
      return one(found?.[0] ?? null);
    },
    async activeFor(userId, prIds) {
      if (!prIds.length) return [];
      const data = must(await rows().select().eq("user_id", userId).in("pr_id", prIds).eq("mode", "change").in("state", [...ACTIVE]));
      const found = (data ?? []).map(toRun);
      const teams = found.flatMap((run) => (run.state === "staged" && run.teamId ? [run.teamId] : []));
      if (!teams.length) return found;
      const working = must(await db.from("teams").select("id").eq("user_id", userId).in("id", teams).in("step", ["coding", "reviewing"]).is("problem", null)) ?? [];
      return found.map((run) => (run.state === "staged" && working.some((t) => t.id === run.teamId) ? { ...run, teamWorks: true } : run));
    },
  };
}
