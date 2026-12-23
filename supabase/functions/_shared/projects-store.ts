// The Supabase side of ProjectStore. Deno only. Every query filters by user id.
import type { ProjectStore } from "./projects.ts";
import type { admin } from "./server.ts";

const must = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
  if (error) throw new Error(`database: ${error.message}`);
  return data;
};

export function projectStore(db: ReturnType<typeof admin>): ProjectStore {
  const pulls = () => db.from("pull_requests");
  return {
    async list(userId) {
      return must(await db.from("projects").select("owner, repo").eq("user_id", userId).order("created_at")) ?? [];
    },
    async add(userId, { owner, repo }) {
      must(await db.from("projects").upsert({ user_id: userId, owner, repo }, { onConflict: "user_id,owner,repo", ignoreDuplicates: true }));
    },
    async remove(userId, { owner, repo }) {
      must(await db.from("projects").delete().eq("user_id", userId).eq("owner", owner).eq("repo", repo));
    },
    async reviewed(userId) {
      return must(await pulls().select("owner, repo").eq("user_id", userId).eq("role", "reviewer").order("updated_at", { ascending: false }).limit(50)) ?? [];
    },
    async visit(userId, role, p) {
      const visited_at = new Date().toISOString();
      // A pull request that is on one of the user's lists stays there.
      must(
        await pulls().upsert(
          { user_id: userId, owner: p.owner, repo: p.repo, number: p.number, title: p.title, url: p.url, updated_at: p.updatedAt, role, author: p.author ?? null, visited_at },
          { onConflict: "user_id,owner,repo,number", ignoreDuplicates: true },
        ),
      );
      const same = { user_id: userId, owner: p.owner, repo: p.repo, number: p.number };
      const [visited, row] = await Promise.all([
        pulls().update({ visited_at }).match(same).not("visited_at", "is", null),
        pulls().select("id").match(same).single(),
      ]);
      must(visited);
      return must(row)!.id;
    },
  };
}
