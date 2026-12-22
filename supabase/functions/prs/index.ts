import { GitHubError, GitHubRest } from "../../../packages/github/src/index.ts";
import { AuthError, githubTokenFor } from "../_shared/auth.ts";
import { getPr, listPrs, refresh, route, toApiError, type InboxDeps } from "../_shared/inbox.ts";
import { inboxStore } from "../_shared/inbox-store.ts";
import { admin, deps, json, serve } from "../_shared/server.ts";

const boundedFetch: typeof fetch = async (input, init) => {
  try {
    return await fetch(input, { ...init, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new GitHubError("GitHub did not answer", 0);
  }
};

serve(async (request) => {
  const db = admin();
  const session = request.headers.get("Authorization")?.replace(/^Bearer /i, "") ?? "";
  const { data } = await db.auth.getUser(session);
  const userId = data.user?.id;
  if (!userId) throw new AuthError("unauthenticated", "sign in again");
  const profile = await db.from("profiles").select("login").eq("user_id", userId).maybeSingle();
  if (profile.error) throw new Error(`database: ${profile.error.message}`);
  if (!profile.data) throw new AuthError("unauthenticated", "sign in with GitHub");
  const user = { id: userId, login: profile.data.login as string };

  const inbox: InboxDeps = {
    store: inboxStore(db),
    now: Date.now,
    github: async () => new GitHubRest({ token: await githubTokenFor(await deps(db), userId), fetch: boundedFetch }),
  };
  const to = route(request.method, request.url);
  try {
    if (to.name === "list") return json(await listPrs(inbox, user, to.cursor));
    if (to.name === "refresh") return json(await refresh(inbox, user));
    return json(await getPr(inbox, user, to.id));
  } catch (error) {
    // GitHub no longer accepts the token, for instance because the user revoked it.
    if (error instanceof GitHubError && error.status === 401) {
      throw new AuthError("unauthenticated", "sign in with GitHub again");
    }
    throw toApiError(error);
  }
});
