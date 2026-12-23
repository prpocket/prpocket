import { GitHubError } from "../../../packages/github/src/index.ts";
import { AuthError } from "../_shared/auth.ts";
import { requireUser, startGitHub, userGitHub } from "../_shared/context.ts";
import { toApiError } from "../_shared/inbox.ts";
import { admin, json, serve } from "../_shared/server.ts";
import { approvePlan, deleteTeam, getTeam, listTeams, startTeam, stopTeam, teamRoute, tryAgain } from "../_shared/team-work.ts";
import { teamDeps } from "../_shared/team-store.ts";

// GET and POST /teams, GET and DELETE /teams/:id, POST /teams/:id/approve, /stop and /again
serve(async (request) => {
  const db = admin();
  const user = await requireUser(db, request);
  const github = userGitHub(db, user.id);
  const deps = teamDeps(db, user.id, github);
  const to = teamRoute(request.method, request.url);
  const body = async () => (await request.json().catch(() => null)) ?? {};
  try {
    if (to.name === "list") return json(await listTeams(deps, user.id));
    if (to.name === "start") {
      startGitHub(github);
      return json(await startTeam(deps, user.id, await body()));
    }
    if (to.name === "get") return json(await getTeam(deps, user.id, to.id));
    if (to.name === "approve") return json(await approvePlan(deps, user.id, to.id, await body()));
    if (to.name === "stop") return json(await stopTeam(deps, user.id, to.id));
    if (to.name === "again") return json(await tryAgain(deps, user.id, to.id));
    if (to.name === "delete") await deleteTeam(deps, user.id, to.id);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof GitHubError && error.status === 401) throw new AuthError("unauthenticated", "sign in with GitHub again");
    throw toApiError(error);
  }
});
