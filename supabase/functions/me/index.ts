import { AuthError, githubTokenFor } from "../_shared/auth.ts";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { requireUser, runDeps, startGitHub, userGitHub } from "../_shared/context.ts";
import { ApiError } from "../_shared/errors.ts";
import { toApiError } from "../_shared/inbox.ts";
import { listNews, markNews } from "../_shared/news-list.ts";
import { newsStore } from "../_shared/news-store.ts";
import { choose, readChoices } from "../_shared/notify.ts";
import { getMerged, getProfile, isMergedRoute, profileRoute } from "../_shared/profile.ts";
import { isPushToken, sendNotices, WELCOME } from "../_shared/push.ts";
import { admin, deps, json, serve } from "../_shared/server.ts";
import { addDevice, removeDevice, watchStore } from "../_shared/watch-store.ts";

serve(async (request) => {
  const db = admin();
  // Before the rest: a person can be called "notifications".
  const whose = profileRoute(request.url);
  if (whose || isMergedRoute(request.url)) {
    if (request.method !== "GET") throw new AuthError("invalid_request", "use GET");
    const user = await requireUser(db, request);
    const github = userGitHub(db, user.id);
    startGitHub(github);
    try {
      const about = { github, now: Date.now };
      return json(whose ? await getProfile(about, user, whose.login ?? user.login) : await getMerged(about, user));
    } catch (error) {
      if (error instanceof GitHubError && error.status === 401) throw new AuthError("unauthenticated", "sign in with GitHub again");
      throw toApiError(error);
    }
  }
  const session = request.headers.get("Authorization")?.replace(/^Bearer /i, "") ?? "";
  const { data } = await db.auth.getUser(session);
  const userId = data.user?.id;
  if (!userId) throw new AuthError("unauthenticated", "sign in again");

  if (new URL(request.url).pathname.endsWith("/push-token")) {
    const { expoToken } = ((await request.json().catch(() => null)) ?? {}) as { expoToken?: unknown };
    if (!isPushToken(expoToken)) throw new ApiError("invalid_request", "expoToken is not valid");
    if (request.method === "DELETE") {
      await removeDevice(db, userId, expoToken);
      return new Response(null, { status: 204 });
    }
    if (request.method !== "PUT") throw new AuthError("invalid_request", "use PUT or DELETE");
    const added = await addDevice(db, userId, expoToken, `${Deno.env.get("SUPABASE_URL")}/functions/v1/watch`);
    // The first one shows the user that notifications really arrive.
    const welcome = added ? await sendNotices(fetch, [expoToken], [WELCOME]) : null;
    return json({ welcome: welcome === null ? "not_needed" : welcome.sent > 0 ? "sent" : "failed" });
  }

  if (new URL(request.url).pathname.endsWith("/notifications")) {
    const store = watchStore(db);
    if (request.method === "GET") return json(await readChoices(store, userId));
    // Never on to DELETE below, which is for the whole account.
    if (request.method !== "PUT") throw new AuthError("invalid_request", "use GET or PUT");
    const body = (await request.json().catch(() => null)) ?? {};
    return json(await choose({ store, runs: runDeps(db, userGitHub(db, userId)), now: Date.now }, userId, body));
  }

  if (new URL(request.url).pathname.endsWith("/me/news")) {
    const store = newsStore(db);
    const { searchParams } = new URL(request.url);
    if (request.method === "GET") return json(await listNews(store, userId, searchParams.get("before"), searchParams.get("filter")));
    if (request.method !== "PUT") throw new AuthError("invalid_request", "use GET or PUT");
    await markNews(store, userId, await request.json().catch(() => null), Date.now());
    return new Response(null, { status: 204 });
  }

  // Only the account's own address: a request about a part of it must never delete it all.
  if (request.method === "DELETE" && new URL(request.url).pathname.endsWith("/me")) {
    // Every table cascades from the account.
    const { error } = await db.auth.admin.deleteUser(userId);
    if (error) throw new Error(error.message);
    return new Response(null, { status: 204 });
  }
  if (request.method !== "GET") throw new AuthError("invalid_request", "use GET or DELETE");

  const [profile, token] = await Promise.all([
    db.from("profiles").select("login").eq("user_id", userId).maybeSingle(),
    deps(db).then((auth) => githubTokenFor(auth, userId)),
  ]);
  if (!profile.data) throw new AuthError("unauthenticated", "sign in with GitHub");
  const response = await fetch("https://api.github.com/user/installations?per_page=100", {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "PRPocket" },
  });
  if (!response.ok) throw new AuthError("github_error", "could not list installations");
  const installed = (await response.json()) as { installations: { account: { login: string } }[] };
  return json({
    login: profile.data.login,
    installations: installed.installations.map((i) => i.account.login),
    hasAnthropicKey: false,
  });
});
