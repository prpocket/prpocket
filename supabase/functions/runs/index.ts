import { GitHubError } from "../../../packages/github/src/index.ts";
import { AuthError } from "../_shared/auth.ts";
import { ApiError } from "../_shared/errors.ts";
import { toApiError } from "../_shared/inbox.ts";
import { confirmRun, discardRun, getDiff, getRun } from "../_shared/runs.ts";
import { requireUser, runDeps, userGitHub } from "../_shared/context.ts";
import { admin, json, serve } from "../_shared/server.ts";

// GET /runs/:id, GET /runs/:id/diff, POST /runs/:id/confirm, POST /runs/:id/discard
serve(async (request) => {
  const db = admin();
  const user = await requireUser(db, request);
  const deps = runDeps(db, userGitHub(db, user.id));
  const parts = new URL(request.url).pathname.split("/").filter(Boolean);
  const [id, action, extra] = parts.slice(parts.indexOf("runs") + 1);
  try {
    if (id && !extra) {
      if (request.method === "GET" && !action) return json(await getRun(deps, user.id, id));
      if (request.method === "GET" && action === "diff") return json(await getDiff(deps, user.id, id));
      if (request.method === "POST" && action === "discard") return json(await discardRun(deps, user.id, id));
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
