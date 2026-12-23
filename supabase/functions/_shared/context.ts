// Who is calling, and clients that act for them. Deno only.
import { GitHubError, GitHubRest } from "../../../packages/github/src/index.ts";
import { AuthError, githubTokenFor, withNewestToken } from "./auth.ts";
import { inboxStore } from "./inbox-store.ts";
import type { RunDeps } from "./runs.ts";
import { ownPrOnly } from "./reviews.ts";
import { runStore } from "./runs-store.ts";
import { admin, deps } from "./server.ts";

type Db = ReturnType<typeof admin>;

export async function requireUser(db: Db, request: Request): Promise<{ id: string; login: string }> {
  const session = request.headers.get("Authorization")?.replace(/^Bearer /i, "") ?? "";
  const { data } = await db.auth.getUser(session);
  const userId = data.user?.id;
  if (!userId) throw new AuthError("unauthenticated", "sign in again");
  const profile = await db.from("profiles").select("login").eq("user_id", userId).maybeSingle();
  if (profile.error) throw new Error(`database: ${profile.error.message}`);
  if (!profile.data) throw new AuthError("unauthenticated", "sign in with GitHub");
  return { id: userId, login: profile.data.login as string };
}

const boundedFetch: typeof fetch = async (input, init) => {
  try {
    return await fetch(input, { ...init, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new GitHubError("GitHub did not answer", 0);
  }
};

/** A client holding this user's token. The token is only read when GitHub is needed. */
export const userGitHub = (db: Db, userId: string) => async (): Promise<GitHubRest> => {
  const token = async () => githubTokenFor(await deps(db), userId);
  return new GitHubRest({ token: await token(), fetch: withNewestToken(boundedFetch, token) });
};

/** For following runs that exist. Anything that starts work on a branch takes `branchDeps`. */
export const runDeps = (db: Db, github: () => Promise<GitHubRest>): RunDeps => ({
  store: runStore(db),
  pr: (userId, prId) => inboxStore(db).getRow(userId, prId),
  anyPr: (userId, prId) => inboxStore(db).getRow(userId, prId),
  github,
  now: Date.now,
  newId: () => crypto.randomUUID(),
});

/** The one guard for Claude runs, setup, updating and squashing: `pr` refuses other people's pull requests. */
export const branchDeps = (db: Db, github: () => Promise<GitHubRest>): RunDeps => ({
  ...runDeps(db, github),
  pr: ownPrOnly(inboxStore(db).getRow),
});
