// The Supabase side of SetupStore. Deno only. Every query filters by user id.
import { must } from "./runs-store.ts";
import type { admin } from "./server.ts";
import type { SetupStore } from "./setups.ts";

export function setupStore(db: ReturnType<typeof admin>): SetupStore {
  const rows = () => db.from("setup_checks");
  return {
    async get(userId, place) {
      const row = must(await rows().select("found, checked_at").eq("user_id", userId).eq("place", place).maybeSingle());
      return row && { found: row.found, checkedAt: row.checked_at };
    },
    async save(userId, place, found, checkedAt) {
      must(await rows().upsert({ user_id: userId, place, found, checked_at: checkedAt }, { onConflict: "user_id,place" }));
    },
    async forget(userId) {
      must(await rows().delete().eq("user_id", userId));
    },
  };
}
