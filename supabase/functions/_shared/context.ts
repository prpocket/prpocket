// Who is calling, and clients that act for them. Deno only.
import { GitHubError, GitHubRest } from "../../../packages/github/src/index.ts";
import { AuthError, claimedUser, githubTokenFor, withNewestToken } from "./auth.ts";
import { inboxStore } from "./inbox-store.ts";
import { newsStore } from "./news-store.ts";
import type { RunDeps } from "./runs.ts";
import { referenceStore } from "./references-store.ts";
import { ownPrOnly } from "./reviews.ts";
import { runStore } from "./runs-store.ts";
import { admin, deps } from "./server.ts";
import { knewWho } from "./timing.ts";

type Db = ReturnType<typeof admin>;

export async function requireUser(db: Db, request: Request): Promise<{ id: string; login: string }> {
  const session = request.headers.get("Authorization")?.replace(/^Bearer /i, "") ?? "";
  const readProfile = async (id: string) => db.from("profiles").select("login").eq("user_id", id).maybeSingle();
  // Read at the same time, and used only when the session turns out to be valid and that user's.
  const claimed = claimedUser(session);
  const [{ data }, early] = await Promise.all([db.auth.getUser(session), claimed ? readProfile(claimed) : null]);
  const userId = data.user?.id;
  if (!userId) throw new AuthError("unauthenticated", "sign in again");
  const profile = early && claimed === userId ? early : await readProfile(userId);
  if (profile.error) throw new Error(`database: ${profile.error.message}`);
  if (!profile.data) throw new AuthError("unauthenticated", "sign in with GitHub");
  knewWho(request);
  return { id: userId, login: profile.data.login as string };
}

const boundedFetch: typeof fetch = async (input, init) => {
  try {
    return await fetch(input, { ...init, signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new GitHubError("GitHub did not answer", 0);
  }
};

/** A client holding this user's token. The token is only read when GitHub is needed, and again only if GitHub refuses it. */
export function userGitHub(db: Db, userId: string): () => Promise<GitHubRest> {
  let client: Promise<GitHubRest> | undefined;
  const token = async () => githubTokenFor(await deps(db), userId);
  const build = async () => new GitHubRest({ token: await token(), fetch: withNewestToken(boundedFetch, token) });
  return () => (client ??= build());
}

/** Reads the token while the database looks something up. For requests that certainly need GitHub. A failure shows where the client is used. */
export const startGitHub = (github: () => Promise<GitHubRest>): void => void github().catch(() => undefined);

/** For following runs that exist. Anything that starts work on a branch takes `branchDeps`. */
export const runDeps = (db: Db, github: () => Promise<GitHubRest>): RunDeps => ({
  store: runStore(db),
  pr: (userId, prId) => inboxStore(db).getRow(userId, prId),
  anyPr: (userId, prId) => inboxStore(db).getRow(userId, prId),
  github,
  news: newsStore(db),
  references: referenceStore(db),
  now: Date.now,
  newId: () => crypto.randomUUID(),
});

/** The one guard for Claude runs, setup, updating and squashing: `pr` refuses other people's pull requests. */
export const branchDeps = (db: Db, github: () => Promise<GitHubRest>): RunDeps => ({
  ...runDeps(db, github),
  pr: ownPrOnly(inboxStore(db).getRow),
});
