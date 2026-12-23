// The Supabase side of TicketStore. Deno only. Every query filters by user id.
import type { admin } from "./server.ts";
import type { TicketStore } from "./tickets.ts";

const must = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
  if (error) throw new Error(`database: ${error.message}`);
  return data;
};

export function ticketStore(db: ReturnType<typeof admin>): TicketStore {
  const rows = () => db.from("projects");
  /** As it is stored, however the caller spells it. */
  const find = async (userId: string, { owner, repo }: { owner: string; repo: string }) =>
    (must(await rows().select("owner, repo, jira").eq("user_id", userId)) ?? []).find((p) => `${p.owner}/${p.repo}`.toLowerCase() === `${owner}/${repo}`.toLowerCase());
  return {
    async jiraOf(userId, project) {
      const row = await find(userId, project);
      return row && (row.jira as string | null);
    },
    async setJira(userId, project, jira) {
      const row = await find(userId, project);
      if (!row) return;
      // Who the user is there belongs to that one Jira.
      const moved = row.jira?.split("/")[0] !== jira.split("/")[0];
      must(await rows().update({ jira, ...(moved ? { jira_person: null } : {}) }).eq("user_id", userId).eq("owner", row.owner).eq("repo", row.repo));
    },
  };
}
