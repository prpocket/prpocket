import { GitHubError } from "../../../packages/github/src/index.ts";
import { AuthError } from "../_shared/auth.ts";
import { requireUser, userGitHub } from "../_shared/context.ts";
import { toApiError } from "../_shared/inbox.ts";
import { addProject, getBoard, listProjects, openPull, type ProjectDeps, projectRoute, removeProject } from "../_shared/projects.ts";
import { projectStore } from "../_shared/projects-store.ts";
import { admin, json, serve } from "../_shared/server.ts";

serve(async (request) => {
  const db = admin();
  const user = await requireUser(db, request);
  const deps: ProjectDeps = { store: projectStore(db), github: userGitHub(db, user.id) };
  const to = projectRoute(request.method, request.url);
  try {
    if (to.name === "list") return json(await listProjects(deps, user));
    if (to.name === "board") return json(await getBoard(deps, to, to.after));
    if (to.name === "add") return json(await addProject(deps, user, to));
    if (to.name === "open") return json(await openPull(deps, user, to, to.number));
    await removeProject(deps, user, to);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof GitHubError && error.status === 401) {
      throw new AuthError("unauthenticated", "sign in with GitHub again");
    }
    throw toApiError(error);
  }
});
