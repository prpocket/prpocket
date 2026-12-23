import { GitHubError } from "../../../packages/github/src/index.ts";
import { AuthError } from "../_shared/auth.ts";
import { ApiError } from "../_shared/errors.ts";
import { toApiError } from "../_shared/inbox.ts";
import { deleteRun, earlierRuns, listRuns } from "../_shared/history.ts";
import { historyStore } from "../_shared/history-store.ts";
import { confirmRun, discardRun, getDiff, getRun, keepRun } from "../_shared/runs.ts";
import { requireUser, runDeps, userGitHub } from "../_shared/context.ts";
import { admin, json, serve } from "../_shared/server.ts";

// GET /runs, GET and DELETE /runs/:id, GET /runs/:id/earlier and /diff, POST /runs/:id/confirm, /discard and /keep
serve(async (request) => {
  const db = admin();
  const user = await requireUser(db, request);
  const deps = runDeps(db, userGitHub(db, user.id));
  const { pathname, searchParams } = new URL(request.url);
  const parts = pathname.split("/").filter(Boolean);
  const [id, action, extra] = parts.slice(parts.indexOf("runs") + 1);
  try {
    if (!id && request.method === "GET") {
      return json(await listRuns({ store: historyStore(db), now: Date.now }, user.id, searchParams.get("before"), searchParams.get("filter")));
    }
    if (id && !extra) {
      if (request.method === "DELETE" && !action) {
        await deleteRun(historyStore(db), user.id, id);
        return new Response(null, { status: 204 });
      }
      if (request.method === "GET" && !action) return json(await getRun(deps, user.id, id));
      if (request.method === "GET" && action === "earlier") return json(await earlierRuns(historyStore(db), user.id, id));
      if (request.method === "GET" && action === "diff") return json(await getDiff(deps, user.id, id));
      if (request.method === "POST" && action === "discard") return json(await discardRun(deps, user.id, id));
      if (request.method === "POST" && action === "keep") return json(await keepRun(deps, user.id, id));
      if (request.method === "POST" && action === "confirm") {
        return json(await confirmRun(deps, user.id, id, (await request.json().catch(() => null)) ?? {}));
      }
    }
    throw new ApiError("not_found", "no such endpoint");
  } catch (error) {
    if (error instanceof GitHubError && error.status === 401) {
      throw new AuthError("unauthenticated", "sign in with GitHub again");
    }
    throw toApiError(error);
  }
});
