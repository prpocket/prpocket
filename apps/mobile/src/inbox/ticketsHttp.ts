// The part of the backend that reads Jira. docs/API.md has the requests.
import type { JiraView, LinkedTicket, TicketPage, TicketSource } from "./tickets.ts";
import type { ProjectRef } from "./types.ts";

type Call = (path: string, method: "GET" | "POST" | "PUT" | "DELETE", payload?: unknown) => Promise<unknown>;

export function ticketCalls(call: Call, projectPath: (project: ProjectRef, rest: string) => string, unexpected: () => Error): TicketSource {
  return {
    async getPrTickets(prId) {
      const found = (await call(`/prs/${encodeURIComponent(prId)}/tickets`, "GET")) as { tickets: LinkedTicket[] } | null;
      if (!Array.isArray(found?.tickets)) throw unexpected();
      return found;
    },
    async listTickets(project, { after, free }) {
      const query = [after && `after=${encodeURIComponent(after)}`, free && "filter=free"].filter(Boolean).join("&");
      const page = (await call(projectPath(project, `/tickets${query && `?${query}`}`), "GET")) as TicketPage | null;
      if (!Array.isArray(page?.tickets) || page.jira === undefined) throw unexpected();
      return page;
    },
    async openTicket(project, key) {
      const opened = (await call(projectPath(project, `/tickets/${encodeURIComponent(key)}`), "POST")) as { id: string } | null;
      if (typeof opened?.id !== "string") throw unexpected();
      return opened;
    },
    async connectJira(project, url) {
      const connected = (await call(projectPath(project, "/jira"), "PUT", { url })) as { jira: JiraView } | null;
      if (typeof connected?.jira?.project !== "string") throw unexpected();
      return connected;
    },
    async disconnectJira(project) {
      await call(projectPath(project, "/jira"), "DELETE");
    },
  };
}
