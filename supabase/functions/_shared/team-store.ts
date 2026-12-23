// The Supabase side of TeamStore. Deno only. The service role skips row-level
// security, so every query here filters by user id.
import { branchDeps, userGitHub } from "./context.ts";
import { historyStore } from "./history-store.ts";
import { inboxStore } from "./inbox-store.ts";
import { issueStore } from "./issues-store.ts";
import { newsStore } from "./news-store.ts";
import { ownPrOnly } from "./reviews.ts";
import { must, toRun } from "./runs-store.ts";
import type { admin } from "./server.ts";
import type { TeamRow } from "./team.ts";
import { advance, type TeamDeps, type TeamStore } from "./team-work.ts";
import type { TeamWatch } from "./watch.ts";
import { setWatchUrl } from "./watch-store.ts";

type Db = ReturnType<typeof admin>;

const toTeam = (r: Record<string, any>): TeamRow => ({
  id: r.id, version: r.version, requestKey: r.request_key, workId: r.work_id, onIssue: r.on_issue, about: r.about, task: r.task, includeFailures: r.include_failures,
  helpers: r.helpers, references: r.reference_count, step: r.step, plan: r.plan, rounds: r.rounds, tasks: r.tasks, problem: r.problem, why: r.why,
  createdAt: r.created_at, updatedAt: r.updated_at,
});

/** Only what may change. Fields left undefined are not sent, so they keep their value. */
const changes = (p: Partial<TeamRow>) => ({ step: p.step, plan: p.plan, rounds: p.rounds, tasks: p.tasks, problem: p.problem, why: p.why, updated_at: p.updatedAt });

/** A little less than the timer's two minutes, so that no team misses every second turn. */
const TURN_MS = 100_000;

export function teamStore(db: Db): TeamStore {
  const rows = () => db.from("teams");
  const pictures = () => db.from("run_references");
  const one = (r: Record<string, any> | null) => r && toTeam(r);
  return {
    async create(userId, team) {
      const { error } = await rows().insert({
        id: team.id, user_id: userId, version: team.version, request_key: team.requestKey, work_id: team.workId, on_issue: team.onIssue, about: team.about,
        task: team.task, include_failures: team.includeFailures, helpers: team.helpers, reference_count: team.references, created_at: team.createdAt, ...changes(team),
      });
      if (!error) return "created";
      if (error.code !== "23505") throw new Error(`database: ${error.message}`);
      return error.message.includes("teams_one_active") ? "active" : "duplicate";
    },
    async byRequestKey(userId, key) {
      return one(must(await rows().select().eq("user_id", userId).eq("request_key", key).maybeSingle()));
    },
    async get(userId, id) {
      return one(must(await rows().select().eq("user_id", userId).eq("id", id).maybeSingle()));
    },
    async update(userId, id, version, patch) {
      const changed = must(await rows().update({ version: version + 1, ...changes(patch) }).eq("user_id", userId).eq("id", id).eq("version", version).select());
      return one(changed?.[0] ?? null);
    },
    async list(userId, limit) {
      return (must(await rows().select().eq("user_id", userId).order("updated_at", { ascending: false }).limit(limit)) ?? []).map(toTeam);
    },
    async runs(userId, id) {
      return (must(await db.from("runs").select().eq("user_id", userId).eq("team_id", id).order("created_at")) ?? []).map(toRun);
    },
    async remove(userId, id) {
      const runs = (must(await db.from("runs").select("id").eq("user_id", userId).eq("team_id", id)) ?? []).map((r) => r.id);
      // Its runs and pictures go with it.
      must(await rows().delete().eq("user_id", userId).eq("id", id));
      if (runs.length) must(await db.from("runs").update({ follows: null }).eq("user_id", userId).in("follows", runs));
    },
    async takePictures(userId, id, ids) {
      const taken = must(await pictures().update({ team_id: id }).eq("user_id", userId).is("run_id", null).is("team_id", null).in("id", ids).select("id"));
      return taken?.length === ids.length;
    },
    async countPictures(userId, id) {
      return (must(await pictures().select("id").eq("user_id", userId).eq("team_id", id)) ?? []).length;
    },
    async lendPictures(userId, id, runId, place) {
      return (must(await pictures().update({ run_id: runId, place }).eq("user_id", userId).eq("team_id", id).select("id")) ?? []).length;
    },
    async dropPictures(userId, id) {
      must(await pictures().delete().eq("user_id", userId).eq("team_id", id));
    },
  };
}

export const teamDeps = (db: Db, userId: string, github = userGitHub(db, userId)): TeamDeps => ({
  store: teamStore(db),
  runs: branchDeps(db, github),
  issues: issueStore(db),
  pull: ownPrOnly(inboxStore(db).getRow),
  followers: historyStore(db).followers,
  news: newsStore(db),
  wakeTimer: () => setWatchUrl(db, `${Deno.env.get("SUPABASE_URL")}/functions/v1/watch`),
  now: Date.now,
  newId: () => crypto.randomUUID(),
});

export function teamWatch(db: Db): TeamWatch {
  // The same as the index teams_working. Only the timer looks across users, and only for whose turn it is.
  const working = () => db.from("teams").select("id, user_id").in("step", ["planning", "coding", "reviewing"]).is("problem", null);
  return {
    async take(now) {
      const due = new Date(now - TURN_MS).toISOString();
      for (;;) {
        const next = must(await working().lte("checked_at", due).order("checked_at").limit(1).maybeSingle());
        if (!next) return null;
        const taken = must(await db.from("teams").update({ checked_at: new Date(now).toISOString() }).eq("user_id", next.user_id).eq("id", next.id).lte("checked_at", due).select("id"));
        // Another call was faster. Try the next one.
        if (!taken?.length) continue;
        const profile = must(await db.from("profiles").select("login").eq("user_id", next.user_id).maybeSingle());
        if (profile) return { user: { id: next.user_id, login: profile.login }, id: next.id };
      }
    },
    async advance(user, id) {
      const { team, moved } = await advance(teamDeps(db, user.id), user.id, id);
      return { team: { id: team.id, prId: team.workId, about: team.about }, ...(moved ? { moved } : {}) };
    },
  };
}
