// The part of the backend that keeps teams. docs/API.md has the requests.
import type { TeamLine, TeamSource, TeamView } from "./team.ts";

type Call = (path: string, method: "GET" | "POST" | "DELETE", payload?: unknown) => Promise<unknown>;

/** `codeOf`: what the server called its refusal. */
export function teamCalls(call: Call, unexpected: () => Error, codeOf: (error: unknown) => string | undefined): TeamSource {
  const team = async (path: string, method: "GET" | "POST", payload?: unknown): Promise<TeamView> => {
    const view = (await call(path, method, payload)) as TeamView | null;
    if (typeof view?.id !== "string" || !Array.isArray(view.tasks)) throw unexpected();
    return view;
  };
  const path = (id: string, action = "") => `/teams/${encodeURIComponent(id)}${action}`;
  return {
    startTeam: (start) => team("/teams", "POST", start),
    getTeam: (id) => team(path(id), "GET"),
    async listTeams() {
      try {
        const found = (await call("/teams", "GET")) as { items: TeamLine[] } | null;
        if (!Array.isArray(found?.items)) throw unexpected();
        return found.items;
      } catch (error) {
        // A backend from before teams has no such address.
        if (codeOf(error)?.toLowerCase() === "not_found") return [];
        throw error;
      }
    },
    approveTeam: (id, plan) => team(path(id, "/approve"), "POST", plan === undefined ? {} : { plan }),
    stopTeam: (id) => team(path(id, "/stop"), "POST"),
    retryTeam: (id) => team(path(id, "/again"), "POST"),
    async deleteTeam(id) {
      await call(path(id), "DELETE");
    },
  };
}
