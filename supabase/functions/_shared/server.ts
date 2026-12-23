// The Supabase side of the Store, and the HTTP helpers. Deno only.
import { createClient } from "npm:@supabase/supabase-js@2";
import { AuthError, type Deps, type Store } from "./auth.ts";
import { makeSealer } from "./crypto.ts";
import { ApiError } from "./errors.ts";
import { timed } from "./timing.ts";

const env = (name: string): string => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

export const admin = () =>
  createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
type Db = ReturnType<typeof admin>;

const must = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
  if (error) throw new Error(`database: ${error.message}`);
  return data;
};

/** Supabase accounts need an email. This one is never mailed. */
export const emailFor = (githubId: number): string => `github-${githubId}@users.prpocket.invalid`;

function supabaseStore(db: Db): Store {
  return {
    async saveFlow(f) {
      must(await db.from("auth_flows").delete().lt("expires_at", new Date().toISOString()));
      must(await db.from("auth_flows").insert({
        state_hash: f.stateHash, app_challenge: f.appChallenge, github_verifier: f.githubVerifier, expires_at: f.expiresAt,
      }));
    },
    async takeFlow(hash) {
      const row = must(await db.from("auth_flows").delete().eq("state_hash", hash).select().maybeSingle());
      return row && { appChallenge: row.app_challenge, githubVerifier: row.github_verifier, expiresAt: row.expires_at };
    },
    async upsertUser({ id, login }) {
      const existing = must(await db.from("profiles").select("user_id").eq("github_id", id).maybeSingle());
      if (existing) {
        must(await db.from("profiles").update({ login }).eq("user_id", existing.user_id));
        return existing.user_id;
      }
      const { data, error } = await db.auth.admin.createUser({ email: emailFor(id), email_confirm: true, app_metadata: { github_id: id } });
      // An earlier sign-in that stopped before the profile was stored leaves the account behind, which would lock this user out.
      const user = data.user ?? (await db.auth.admin.generateLink({ type: "magiclink", email: emailFor(id) })).data.user;
      // Only the server can set app_metadata, so an account someone registered under this address is not taken over.
      if (!user || user.app_metadata?.github_id !== id) throw new Error(`could not create the account: ${error?.message}`);
      must(await db.from("profiles").upsert({ user_id: user.id, github_id: id, login }));
      return user.id;
    },
    async saveTokens(userId, row) {
      must(await db.from("github_tokens").upsert({ user_id: userId, ...row }));
    },
    async getTokens(userId) {
      return must(await db.from("github_tokens").select().eq("user_id", userId).maybeSingle());
    },
    async replaceTokens(userId, oldRefreshEnc, row) {
      const rows = must(await db.from("github_tokens").update(row).eq("user_id", userId).eq("refresh_enc", oldRefreshEnc).select("user_id"));
      return (rows?.length ?? 0) === 1;
    },
    async saveCode(c) {
      must(await db.from("app_codes").delete().lt("expires_at", new Date().toISOString()));
      must(await db.from("app_codes").insert({
        code_hash: c.codeHash, user_id: c.userId, app_challenge: c.appChallenge, expires_at: c.expiresAt,
      }));
    },
    async takeCode(hash) {
      const row = must(await db.from("app_codes").delete().eq("code_hash", hash).select().maybeSingle());
      return row && { userId: row.user_id, appChallenge: row.app_challenge, expiresAt: row.expires_at };
    },
  };
}

export async function deps(db: Db = admin()): Promise<Deps> {
  return {
    store: supabaseStore(db),
    sealer: await makeSealer(env("TOKEN_ENCRYPTION_KEY")),
    fetch,
    now: Date.now,
    clientId: env("GITHUB_APP_CLIENT_ID"),
    clientSecret: env("GITHUB_APP_CLIENT_SECRET"),
    redirectUri: `${env("SUPABASE_URL")}/functions/v1/auth-callback`,
  };
}

export const json = (body: unknown, status = 200): Response => Response.json(body, { status });

/** Errors become the shape in docs/API.md. Unexpected ones are logged and not echoed. */
export function serve(handler: (request: Request) => Promise<Response>): void {
  const answer = async (request: Request): Promise<Response> => {
    try {
      return await handler(request);
    } catch (error) {
      if (error instanceof AuthError) {
        const status = { invalid_request: 400, unauthenticated: 401, github_error: 502 }[error.code];
        return json({ error: { code: error.code, message: error.message } }, status);
      }
      if (error instanceof ApiError) {
        const headers: HeadersInit = error.retryAfter ? { "Retry-After": String(error.retryAfter) } : {};
        return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status, headers });
      }
      console.error(error);
      return json({ error: { code: "internal", message: "something went wrong" } }, 500);
    }
  };
  Deno.serve(async (request) => {
    const from = performance.now();
    return timed(request, await answer(request), from);
  });
}
