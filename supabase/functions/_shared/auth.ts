// Sign-in and token refresh. Storage and the network are injected, so it is testable offline.
import { randomToken, sha256, type Sealer } from "./crypto.ts";

export interface TokenRow {
  access_enc: string;
  refresh_enc: string;
  access_expires_at: string;
  refresh_expires_at: string;
}

export interface Store {
  saveFlow(flow: { stateHash: string; appChallenge: string; githubVerifier: string; expiresAt: string }): Promise<void>;
  /** Deletes and returns in one step, so a state works once. */
  takeFlow(stateHash: string): Promise<{ appChallenge: string; githubVerifier: string; expiresAt: string } | null>;
  /** Finds or creates the user for a GitHub account, and returns our user id. */
  upsertUser(github: { id: number; login: string }): Promise<string>;
  saveTokens(userId: string, row: TokenRow): Promise<void>;
  getTokens(userId: string): Promise<TokenRow | null>;
  /** Saves only if the stored refresh token is still `oldRefreshEnc`. */
  replaceTokens(userId: string, oldRefreshEnc: string, row: TokenRow): Promise<boolean>;
  saveCode(code: { codeHash: string; userId: string; appChallenge: string; expiresAt: string }): Promise<void>;
  takeCode(codeHash: string): Promise<{ userId: string; appChallenge: string; expiresAt: string } | null>;
}

export interface Deps {
  store: Store;
  sealer: Sealer;
  fetch: typeof fetch;
  now: () => number;
  /** Replaced in tests, so they don't really wait. */
  wait?: (ms: number) => Promise<unknown>;
  clientId: string;
  clientSecret: string;
  /** Must equal the callback URL registered on the GitHub App. */
  redirectUri: string;
}

export class AuthError extends Error {
  readonly code: "invalid_request" | "unauthenticated" | "github_error";
  constructor(code: AuthError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

/** Where the app receives its one-time code. */
export const APP_REDIRECT = "prpocket://auth";
const FLOW_MS = 10 * 60_000;
const CODE_MS = 2 * 60_000;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

/** Step 1: the app opens this in a browser with the SHA-256 (base64url) of a secret it keeps. */
export async function startSignIn(deps: Deps, appChallenge: string): Promise<string> {
  if (!CHALLENGE.test(appChallenge)) throw new AuthError("invalid_request", "challenge must be a SHA-256 in base64url");
  const state = randomToken();
  const githubVerifier = randomToken();
  await deps.store.saveFlow({
    stateHash: await sha256(state),
    appChallenge,
    githubVerifier,
    expiresAt: new Date(deps.now() + FLOW_MS).toISOString(),
  });
  const url = new URL("https://github.com/login/oauth/authorize");
  url.search = new URLSearchParams({
    client_id: deps.clientId,
    redirect_uri: deps.redirectUri,
    state,
    code_challenge: await sha256(githubVerifier),
    code_challenge_method: "S256",
  }).toString();
  return url.toString();
}

async function tokenRequest(deps: Deps, userBound: Record<string, string>) {
  const response = await deps.fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json" },
    body: new URLSearchParams({ client_id: deps.clientId, client_secret: deps.clientSecret, ...userBound }),
  }).catch(() => {
    throw new AuthError("github_error", "GitHub did not answer. Try again in a moment.");
  });
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  const { access_token, refresh_token, expires_in, refresh_token_expires_in } = body;
  if (typeof access_token !== "string") {
    // Only "bad_refresh_token" and "bad_verification_code" are about the user. An outage must not sign anyone out.
    const refused = typeof body.error === "string" && body.error.startsWith("bad_");
    throw new AuthError(refused ? "unauthenticated" : "github_error", `GitHub refused the sign-in (${String(body.error ?? response.status)})`);
  }
  if (typeof refresh_token !== "string" || typeof expires_in !== "number") {
    throw new AuthError("github_error", "GitHub sent no refresh token: turn on token expiry in the GitHub App");
  }
  return {
    access: access_token,
    refresh: refresh_token,
    accessExpiresAt: new Date(deps.now() + expires_in * 1000).toISOString(),
    refreshExpiresAt: new Date(deps.now() + Number(refresh_token_expires_in ?? 0) * 1000).toISOString(),
  };
}

async function sealTokens(deps: Deps, userId: string, t: Awaited<ReturnType<typeof tokenRequest>>): Promise<TokenRow> {
  return {
    access_enc: await deps.sealer.seal(t.access, userId),
    refresh_enc: await deps.sealer.seal(t.refresh, userId),
    access_expires_at: t.accessExpiresAt,
    refresh_expires_at: t.refreshExpiresAt,
  };
}

/** Step 2: GitHub sends the browser back. Returns the `prpocket://` URL to redirect to. */
export async function finishSignIn(deps: Deps, code: string, state: string): Promise<string> {
  const flow = await deps.store.takeFlow(await sha256(state));
  if (!flow || Date.parse(flow.expiresAt) < deps.now()) {
    throw new AuthError("invalid_request", "this sign-in has expired; start again from the app");
  }
  const tokens = await tokenRequest(deps, { code, redirect_uri: deps.redirectUri, code_verifier: flow.githubVerifier });
  const response = await deps.fetch("https://api.github.com/user", {
    headers: { Authorization: `Bearer ${tokens.access}`, Accept: "application/vnd.github+json", "User-Agent": "PRPocket" },
  });
  const user = (await response.json().catch(() => ({}))) as { id?: unknown; login?: unknown };
  if (!response.ok || typeof user.id !== "number" || typeof user.login !== "string") {
    throw new AuthError("github_error", "could not read your GitHub profile");
  }
  const userId = await deps.store.upsertUser({ id: user.id, login: user.login });
  await deps.store.saveTokens(userId, await sealTokens(deps, userId, tokens));
  const appCode = randomToken();
  await deps.store.saveCode({
    codeHash: await sha256(appCode),
    userId,
    appChallenge: flow.appChallenge,
    expiresAt: new Date(deps.now() + CODE_MS).toISOString(),
  });
  return `${APP_REDIRECT}?code=${appCode}`;
}

/** Step 3: the app proves it started the flow. Another app that grabbed the redirect cannot. */
export async function redeemCode(deps: Deps, appCode: string, verifier: string): Promise<string> {
  const found = await deps.store.takeCode(await sha256(appCode));
  if (!found || Date.parse(found.expiresAt) < deps.now() || (await sha256(verifier)) !== found.appChallenge) {
    throw new AuthError("unauthenticated", "that sign-in code is not valid; start again");
  }
  return found.userId;
}

const SAVING_TRIES = 6;
const SAVING_MS = 500;
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/** Whose session this says it is. Nothing is checked here, so it decides nothing by itself. */
export function claimedUser(session: string): string | null {
  try {
    const { sub } = JSON.parse(atob(session.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return typeof sub === "string" && /^[0-9a-f-]{36}$/i.test(sub) ? sub : null;
  } catch {
    return null;
  }
}

/** A usable GitHub token for a user, refreshed when it is about to expire. */
export async function githubTokenFor(deps: Deps, userId: string): Promise<string> {
  const row = await deps.store.getTokens(userId);
  if (!row) throw new AuthError("unauthenticated", "sign in with GitHub again");
  const fresh = (r: TokenRow) => Date.parse(r.access_expires_at) - deps.now() > 5 * 60_000;
  if (fresh(row)) return deps.sealer.open(row.access_enc, userId);
  try {
    const refresh = await deps.sealer.open(row.refresh_enc, userId);
    const tokens = await tokenRequest(deps, { grant_type: "refresh_token", refresh_token: refresh });
    const next = await sealTokens(deps, userId, tokens);
    if (await deps.store.replaceTokens(userId, row.refresh_enc, next)) return tokens.access;
  } catch (error) {
    // Refresh tokens work once: another request may have just used this one, and be about to save what it got.
    const refused = error instanceof AuthError && error.code === "unauthenticated";
    for (let tries = 1; ; tries++) {
      const latest = await deps.store.getTokens(userId);
      if (latest && latest.refresh_enc !== row.refresh_enc) break;
      if (!latest || !refused || tries > SAVING_TRIES) throw error;
      await (deps.wait ?? pause)(SAVING_MS);
    }
  }
  const latest = await deps.store.getTokens(userId);
  if (latest && fresh(latest)) return deps.sealer.open(latest.access_enc, userId);
  throw new AuthError("unauthenticated", "sign in with GitHub again");
}

/**
 * GitHub ends the old access token the moment it is refreshed, also for requests that are
 * under way elsewhere. One that is refused goes out again when there is a newer token by now.
 * GitHub did nothing for the refused one, so that is safe for writes too.
 */
export function withNewestToken(send: typeof fetch, newest: () => Promise<string>): typeof fetch {
  let newer: string | undefined;
  return async (input, init) => {
    const headers = new Headers(init?.headers);
    const go = () => {
      if (newer !== undefined) headers.set("Authorization", `Bearer ${newer}`);
      return send(input, { ...init, headers });
    };
    const used = newer ?? headers.get("Authorization")?.replace("Bearer ", "");
    const response = await go();
    if (response.status !== 401) return response;
    const token = await newest();
    if (token === used) return response;
    newer = token;
    return go();
  };
}
