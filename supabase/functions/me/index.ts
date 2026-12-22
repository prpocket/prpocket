import { AuthError, githubTokenFor } from "../_shared/auth.ts";
import { admin, deps, json, serve } from "../_shared/server.ts";

serve(async (request) => {
  const db = admin();
  const session = request.headers.get("Authorization")?.replace(/^Bearer /i, "") ?? "";
  const { data } = await db.auth.getUser(session);
  const userId = data.user?.id;
  if (!userId) throw new AuthError("unauthenticated", "sign in again");

  if (request.method === "DELETE") {
    // Every table cascades from the account.
    const { error } = await db.auth.admin.deleteUser(userId);
    if (error) throw new Error(error.message);
    return new Response(null, { status: 204 });
  }
  if (request.method !== "GET") throw new AuthError("invalid_request", "use GET or DELETE");

  const profile = await db.from("profiles").select("login").eq("user_id", userId).maybeSingle();
  if (!profile.data) throw new AuthError("unauthenticated", "sign in with GitHub");
  const token = await githubTokenFor(await deps(db), userId);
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
