// The Supabase side of AssignedStore. Deno only. Every query filters by user id.
import type { AssignedStore, JiraProject } from "./assigned.ts";
import { must } from "./runs-store.ts";
import type { admin } from "./server.ts";

export function assignedStore(db: ReturnType<typeof admin>): AssignedStore {
  return {
    async jiraProjects(userId) {
      const rows = must(await db.from("projects").select("owner, repo, jira, jira_person").eq("user_id", userId).like("jira", "%/%").order("created_at")) ?? [];
      return rows.map((r): JiraProject => ({ owner: r.owner, repo: r.repo, jira: r.jira, person: r.jira_person }));
    },
    async setPerson(userId, host, person) {
      // A checked host has none of the signs that mean something here.
      must(await db.from("projects").update({ jira_person: person }).eq("user_id", userId).like("jira", `${host}/%`));
    },
    async ownPulls(userId) {
      return must(await db.from("pull_requests").select("id, owner, repo, number").eq("user_id", userId).eq("role", "author").limit(200)) ?? [];
    },
  };
}
