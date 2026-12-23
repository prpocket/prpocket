import { GitHubError } from "../../../packages/github/src/index.ts";
import { AuthError } from "../_shared/auth.ts";
import { requireUser, userGitHub } from "../_shared/context.ts";
import { ApiError } from "../_shared/errors.ts";
import { toApiError } from "../_shared/inbox.ts";
import { addReference, handOver, MAX_DATA } from "../_shared/references.ts";
import { referenceStore } from "../_shared/references-store.ts";
import { githubKeys, verifyJobToken } from "../_shared/references-token.ts";
import { admin, json, serve } from "../_shared/server.ts";

const key = githubKeys({ fetch: (input, init) => fetch(input, init), now: Date.now });

/** A picture and a little around it. Read only when it is not longer than that. */
async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  const tooLarge = () => new ApiError("invalid_request", "This picture is too large.");
  const limit = MAX_DATA + 1_000;
  if (Number(request.headers.get("Content-Length")) > limit) throw tooLarge();
  const text = await request.text();
  if (text.length > limit) throw tooLarge();
  try {
    return JSON.parse(text) ?? {};
  } catch {
    return {};
  }
}

// POST /references by the app, and POST /references/fetch by a workflow run, which has no session but GitHub's token.
serve(async (request) => {
  const db = admin();
  const store = referenceStore(db);
  const parts = new URL(request.url).pathname.split("/").filter(Boolean);
  const [action, extra] = parts.slice(parts.indexOf("references") + 1);
  if (request.method !== "POST" || extra || (action && action !== "fetch")) throw new ApiError("not_found", "no such endpoint");
  try {
    if (!action) {
      const user = await requireUser(db, request);
      return json(await addReference(store, user.id, await bodyOf(request)), 201);
    }
    const token = request.headers.get("Authorization")?.replace(/^Bearer /i, "") ?? "";
    const files = await handOver(
      {
        store,
        verify: (t) =>
          verifyJobToken(t, { key, audience: `${Deno.env.get("SUPABASE_URL")}/functions/v1/references`, now: Date.now }).catch((error) => {
            console.error(error);
            throw new ApiError("github_error", "GitHub's keys could not be read. Try again in a moment.");
          }),
        title: async (userId, repository, runId) => {
          const [owner, repo] = repository.split("/");
          return (await userGitHub(db, userId)()).getWorkflowRunTitle(owner, repo, runId);
        },
      },
      token,
      await bodyOf(request),
    );
    return Response.json(files, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof GitHubError && error.status === 401) throw new AuthError("unauthenticated", "sign in with GitHub again");
    throw toApiError(error);
  }
});
