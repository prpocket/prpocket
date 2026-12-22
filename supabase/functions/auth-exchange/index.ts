import { AuthError, redeemCode } from "../_shared/auth.ts";
import { admin, deps, json, serve } from "../_shared/server.ts";

// Answers a one-time token the app turns into a session with verifyOtp({ token_hash, type: "magiclink" }).
serve(async (request) => {
  if (request.method !== "POST") throw new AuthError("invalid_request", "use POST");
  const body = await request.json().catch(() => null);
  if (typeof body?.code !== "string" || typeof body?.verifier !== "string") {
    throw new AuthError("invalid_request", "code and verifier are required");
  }
  const db = admin();
  const userId = await redeemCode(await deps(db), body.code, body.verifier);
  const user = await db.auth.admin.getUserById(userId);
  const email = user.data.user?.email;
  if (!email) throw new AuthError("unauthenticated", "account not found");
  const link = await db.auth.admin.generateLink({ type: "magiclink", email });
  const tokenHash = link.data.properties?.hashed_token;
  if (!tokenHash) throw new Error(`could not create a session: ${link.error?.message}`);
  return json({ tokenHash });
});
