import { AuthError, finishSignIn } from "../_shared/auth.ts";
import { deps, serve } from "../_shared/server.ts";

serve(async (request) => {
  const query = new URL(request.url).searchParams;
  const code = query.get("code");
  const state = query.get("state");
  if (!code || !state) throw new AuthError("invalid_request", "sign-in was cancelled");
  const location = await finishSignIn(await deps(), code, state);
  return new Response(null, { status: 302, headers: { Location: location } });
});
