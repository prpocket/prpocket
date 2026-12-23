// The Supabase side of the pictures. Deno only. The service role skips row-level
// security, so every query here filters by user id.
import type { ReferenceStore } from "./references.ts";
import { must } from "./runs-store.ts";
import type { admin } from "./server.ts";

export function referenceStore(db: ReturnType<typeof admin>): ReferenceStore {
  const rows = () => db.from("run_references");
  return {
    async add(userId, { data, frame }, keep) {
      const id = crypto.randomUUID();
      must(await rows().insert({ id, user_id: userId, data, frame }));
      const old = must(await rows().select("id").eq("user_id", userId).is("run_id", null).is("team_id", null).order("created_at", { ascending: false }).range(keep, keep + 99));
      if (old?.length) must(await rows().delete().eq("user_id", userId).is("run_id", null).is("team_id", null).in("id", old.map((r) => r.id)));
      return id;
    },
    async bind(userId, runId, place, ids) {
      const bound = must(await rows().update({ run_id: runId, place }).eq("user_id", userId).is("run_id", null).is("team_id", null).in("id", ids).select("id"));
      return bound?.length === ids.length;
    },
    async release(userId, runId) {
      must(await rows().update({ run_id: null, place: null }).eq("user_id", userId).eq("run_id", runId));
    },
    async drop(userId, runId) {
      must(await rows().delete().eq("user_id", userId).eq("run_id", runId));
    },
    async userByGitHubId(githubId) {
      return must(await db.from("profiles").select("user_id").eq("github_id", githubId).maybeSingle())?.user_id ?? null;
    },
    async forRun(userId, runId) {
      const run = must(await db.from("runs").select("state").eq("user_id", userId).eq("id", runId).maybeSingle());
      if (!["queued", "running", "unknown"].includes(run?.state)) return null;
      const found = must(await rows().select("place, data, frame").eq("user_id", userId).eq("run_id", runId).order("created_at")) ?? [];
      return found.length ? { place: found[0].place ?? "", pictures: found.map(({ data, frame }) => ({ data, frame })) } : null;
    },
  };
}
