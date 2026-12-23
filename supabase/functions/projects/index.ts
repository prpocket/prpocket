import { GitHubError } from "../../../packages/github/src/index.ts";
import { listAssigned, listJiraPeople, setJiraPerson } from "../_shared/assigned.ts";
import { assignedStore } from "../_shared/assigned-store.ts";
import { AuthError } from "../_shared/auth.ts";
import { requireUser, startGitHub, userGitHub } from "../_shared/context.ts";
import { toApiError } from "../_shared/inbox.ts";
import { manage, manageRoute } from "../_shared/manage.ts";
import { addProject, getBoard, listIssues, listProjects, openPull, type ProjectDeps, projectRoute, removeProject } from "../_shared/projects.ts";
import { getReleaseNotes } from "../_shared/release-notes.ts";
import { openIssue, startedView } from "../_shared/issues.ts";
import { publicJira } from "../_shared/jira.ts";
import { connectJira, disconnectJira, listTickets, openTicket } from "../_shared/tickets.ts";
import { ticketStore } from "../_shared/tickets-store.ts";
import { issueStore } from "../_shared/issues-store.ts";
import { runStore } from "../_shared/runs-store.ts";
import { projectStore } from "../_shared/projects-store.ts";
import { changeLabels, getLabels } from "../_shared/triage.ts";
import { admin, json, serve } from "../_shared/server.ts";

serve(async (request) => {
  const db = admin();
  const user = await requireUser(db, request);
  const github = userGitHub(db, user.id);
  const issues = issueStore(db);
  const deps: ProjectDeps = { store: projectStore(db), github };
  const tickets = { store: ticketStore(db), jira: publicJira(), github, issues };
  // A slow Jira must not hold up what the others have.
  const assigned = { store: assignedStore(db), issues, github, jira: publicJira(fetch, 5_000) };
  const managing = manageRoute(request.method, request.url);
  // projectRoute refuses what it doesn't know, so it only gets the rest.
  const to = managing ?? projectRoute(request.method, request.url);
  if (!["remove", "disconnectJira", "jiraPeople", "setJiraPerson"].includes(to.name)) startGitHub(github);
  try {
    if (managing) return json(await manage({ store: deps.store, github }, user, managing, async () => (await request.json().catch(() => null)) ?? {}));
    if (to.name === "list") {
      const [projects, started] = await Promise.all([listProjects(deps, user), issues.started(user.id)]);
      return json({ ...projects, issues: started.map(startedView) });
    }
    if (to.name === "assigned") return json(await listAssigned(assigned, user));
    if (to.name === "jiraPeople") return json(await listJiraPeople(assigned, user, to));
    if (to.name === "setJiraPerson") return json(await setJiraPerson(assigned, user, to, (await request.json().catch(() => null)) ?? {}));
    if (to.name === "board") return json(await getBoard(deps, to, to.after));
    if (to.name === "issues") return json(await listIssues(deps, to, to.after, to.filter));
    if (to.name === "changes") return json(await getReleaseNotes({ github }, to));
    if (to.name === "add") return json(await addProject(deps, user, to));
    if (to.name === "open") return json(await openPull(deps, user, to, to.number));
    if (to.name === "openIssue") {
      return json(await openIssue({ store: issues, runs: runStore(db), github, jira: tickets.jira }, user, to, to.number));
    }
    if (to.name === "tickets") return json(await listTickets(tickets, user, to, to.after, to.filter));
    if (to.name === "openTicket") return json(await openTicket(tickets, user, to, to.key));
    if (to.name === "connectJira") return json(await connectJira(tickets, user, to, (await request.json().catch(() => null)) ?? {}));
    if (to.name === "disconnectJira") {
      await disconnectJira(tickets, user, to);
      return new Response(null, { status: 204 });
    }
    if (to.name === "labels") return json(await getLabels({ issues, github }, to, to.number));
    if (to.name === "changeLabels") return json(await changeLabels({ issues, github }, to, to.number, (await request.json().catch(() => null)) ?? {}));
    await removeProject(deps, user, to);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof GitHubError && error.status === 401) {
      throw new AuthError("unauthenticated", "sign in with GitHub again");
    }
    throw toApiError(error);
  }
});
