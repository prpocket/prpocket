// The Supabase side of notifications. Deno only.
import { choicesFrom, type NotifyStore } from "./notify.ts";
import type { admin } from "./server.ts";
import type { WatchStore } from "./watch.ts";

type Db = ReturnType<typeof admin>;

const must = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
  if (error) throw new Error(`database: ${error.message}`);
  return data;
};

/** A little less than the timer's two minutes, so that nobody misses every second turn. */
const TURN_MS = 100_000;
const MAX_DEVICES = 10;

export function watchStore(db: Db): WatchStore & NotifyStore {
  return {
    async takeUser(now) {
      const due = new Date(now - TURN_MS).toISOString();
      for (;;) {
        const next = must(await db.from("push_devices").select("user_id").lte("checked_at", due).order("checked_at").limit(1).maybeSingle());
        if (!next) return null;
        const taken = must(
          await db.from("push_devices").update({ checked_at: new Date(now).toISOString() }).eq("user_id", next.user_id).lte("checked_at", due).select("user_id"),
        );
        // Another call was faster. Try the next user.
        if (!taken?.length) continue;
        const profile = must(await db.from("profiles").select("login").eq("user_id", next.user_id).maybeSingle());
        if (profile) return { id: next.user_id, login: profile.login };
      }
    },
    async tokensOf(userId) {
      return (must(await db.from("push_devices").select("token").eq("user_id", userId)) ?? []).map((r) => r.token);
    },
    async forget(tokens) {
      if (tokens.length) must(await db.from("push_devices").delete().in("token", tokens));
    },
    async workingRuns(userId) {
      const rows = must(await db.from("runs").select("id").eq("user_id", userId).in("state", ["queued", "running", "unknown"]).order("created_at", { ascending: false }));
      return (rows ?? []).map((r) => r.id);
    },
    async choices(userId) {
      return choicesFrom(must(await db.from("notification_choices").select("kind, enabled, enabled_at").eq("user_id", userId)) ?? []);
    },
    async choose(userId, kind, on, at) {
      const rows = db.from("notification_choices");
      if (!on) must(await rows.upsert({ user_id: userId, kind, enabled: false }));
      else must(await rows.update({ enabled: true, enabled_at: new Date(at).toISOString() }).eq("user_id", userId).eq("kind", kind).eq("enabled", false));
    },
    async mute(userId, prId, muted, at) {
      const rows = db.from("pull_requests");
      if (muted) must(await rows.update({ muted }).eq("user_id", userId).eq("id", prId));
      else must(await rows.update({ muted, unmuted_at: new Date(at).toISOString() }).eq("user_id", userId).eq("id", prId).eq("muted", true));
    },
  };
}

/** Tells the timer where to call. It calls nobody before that. */
export async function setWatchUrl(db: Db, watchUrl: string): Promise<void> {
  must(await db.from("watch_config").update({ url: watchUrl }).eq("id", true).or(`url.is.null,url.neq."${watchUrl}"`));
}

/** Adds a phone. True when this user did not have it yet. */
export async function addDevice(db: Db, userId: string, token: string, watchUrl: string): Promise<boolean> {
  await setWatchUrl(db, watchUrl);
  const known = must(await db.from("push_devices").select("user_id").eq("token", token).maybeSingle());
  if (known?.user_id === userId) return false;
  must(await db.from("push_devices").upsert({ token, user_id: userId, created_at: new Date().toISOString() }));
  const all = must(await db.from("push_devices").select("token").eq("user_id", userId).order("created_at", { ascending: false })) ?? [];
  if (all.length > MAX_DEVICES) must(await db.from("push_devices").delete().in("token", all.slice(MAX_DEVICES).map((r) => r.token)));
  return true;
}

export async function removeDevice(db: Db, userId: string, token: string): Promise<void> {
  must(await db.from("push_devices").delete().eq("user_id", userId).eq("token", token));
}

export async function isTimer(db: Db, key: string | null): Promise<boolean> {
  const row = must(await db.from("watch_config").select("key").maybeSingle());
  return key !== null && key.length > 0 && row?.key === key;
}
