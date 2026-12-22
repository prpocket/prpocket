import { startSignIn } from "../_shared/auth.ts";
import { deps, serve } from "../_shared/server.ts";

serve(async (request) => {
  const challenge = new URL(request.url).searchParams.get("challenge") ?? "";
  return Response.redirect(await startSignIn(await deps(), challenge), 302);
});
