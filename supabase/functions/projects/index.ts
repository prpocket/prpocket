import { GitHubError } from "../../../packages/github/src/index.ts";
import { AuthError } from "../_shared/auth.ts";
import { requireUser, userGitHub } from "../_shared/context.ts";
import { toApiError } from "../_shared/inbox.ts";
import { manage, manageRoute } from "../_shared/manage.ts";
import { addProject, getBoard, listIssues, listProjects, openPull, type ProjectDeps, projectRoute, removeProject } from "../_shared/projects.ts";
import { openIssue } from "../_shared/issues.ts";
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
  try {
    const managing = manageRoute(request.method, request.url);
    if (managing) return json(await manage({ store: deps.store, github }, user, managing, async () => (await request.json().catch(() => null)) ?? {}));
    const to = projectRoute(request.method, request.url);
    if (to.name === "list") {
      const [projects, started] = await Promise.all([listProjects(deps, user), issues.started(user.id)]);
      return json({ ...projects, issues: started.map(({ branch: _, ...issue }) => issue) });
    }
    if (to.name === "board") return json(await getBoard(deps, to, to.after));
    if (to.name === "issues") return json(await listIssues(deps, to, to.after, to.filter));
    if (to.name === "add") return json(await addProject(deps, user, to));
    if (to.name === "open") return json(await openPull(deps, user, to, to.number));
    if (to.name === "openIssue") {
      return json(await openIssue({ store: issues, runs: runStore(db), github }, user, to, to.number));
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
