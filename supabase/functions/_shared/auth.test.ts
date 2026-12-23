import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { makeSealer, sha256 } from "./crypto.ts";
import { AuthError, claimedUser, finishSignIn, githubTokenFor, redeemCode, startSignIn, withNewestToken, type Deps, type Store, type TokenRow } from "./auth.ts";

const KEY = randomBytes(32).toString("base64");

async function setup() {
  const flows = new Map<string, any>(), codes = new Map<string, any>(), tokens = new Map<string, TokenRow>();
  const state = { now: 1_000_000, calls: [] as Record<string, string>[], issued: 0, refuse: false, outage: null as Response | null, waited: 0, onWait: () => {} };
  const store: Store = {
    saveFlow: async (f) => void flows.set(f.stateHash, f),
    takeFlow: async (h) => { const f = flows.get(h); flows.delete(h); return f ?? null; },
    upsertUser: async (g) => `user-${g.id}`,
    saveTokens: async (u, r) => void tokens.set(u, r),
    getTokens: async (u) => tokens.get(u) ?? null,
    replaceTokens: async (u, old, r) => { if (tokens.get(u)?.refresh_enc !== old) return false; tokens.set(u, r); return true; },
    saveCode: async (c) => void codes.set(c.codeHash, c),
    takeCode: async (h) => { const c = codes.get(h); codes.delete(h); return c ?? null; },
  };
  const fakeFetch = (async (url: string, init?: RequestInit) => {
    if (url.endsWith("/user")) return Response.json({ id: 7, login: "octo" });
    state.calls.push(Object.fromEntries(init!.body as URLSearchParams));
    if (state.outage) return state.outage.clone();
    if (state.refuse) return Response.json({ error: "bad_refresh_token" });
    const n = ++state.issued;
    return Response.json({ access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: 28800, refresh_token_expires_in: 15_000_000 });
  }) as typeof fetch;
  const deps: Deps = {
    store, sealer: await makeSealer(KEY), fetch: fakeFetch, now: () => state.now,
    wait: async (ms) => { state.waited += ms; state.onWait(); },
    clientId: "cid", clientSecret: "shh", redirectUri: "https://x.test/auth-callback",
  };
  return { deps, state, tokens, flows, codes };
}

const verifier = "app-secret-verifier";

async function signIn(deps: Deps) {
  const url = new URL(await startSignIn(deps, await sha256(verifier)));
  const back = new URL(await finishSignIn(deps, "gh-code", url.searchParams.get("state")!));
  return { url, back, appCode: back.searchParams.get("code")! };
}

test("a full sign-in uses PKCE and hands the app a one-time code", async () => {
  const { deps, state, tokens } = await setup();
  const { url, back, appCode } = await signIn(deps);
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.equal(await sha256(state.calls[0].code_verifier), url.searchParams.get("code_challenge"));
  assert.equal(back.protocol, "prpocket:");
  assert.ok(!back.toString().includes("access-"), "no GitHub token may reach the phone");
  assert.ok(!JSON.stringify([...tokens]).includes("access-1"), "tokens are stored encrypted");
  assert.equal(await redeemCode(deps, appCode, verifier), "user-7");
  await assert.rejects(() => redeemCode(deps, appCode, verifier), /not valid/);
});

test("a stolen code is useless without the app's secret", async () => {
  const { deps } = await setup();
  const { appCode } = await signIn(deps);
  await assert.rejects(() => redeemCode(deps, appCode, "guess"), /not valid/);
  await assert.rejects(() => redeemCode(deps, appCode, verifier), /not valid/); // burnt
});

test("state works once, expires, and must be ours", async () => {
  const { deps, state } = await setup();
  await assert.rejects(() => finishSignIn(deps, "c", "made-up"), /expired/);
  const url = new URL(await startSignIn(deps, await sha256(verifier)));
  state.now += 11 * 60_000;
  await assert.rejects(() => finishSignIn(deps, "c", url.searchParams.get("state")!), /expired/);
  assert.equal(state.calls.length, 0);
});

test("a bad challenge is rejected", async () => {
  const { deps } = await setup();
  await assert.rejects(() => startSignIn(deps, "short"), (e: unknown) => e instanceof AuthError && e.code === "invalid_request");
});

test("tokens are reused while fresh and refreshed when nearly expired", async () => {
  const { deps, state } = await setup();
  await signIn(deps);
  assert.equal(await githubTokenFor(deps, "user-7"), "access-1");
  state.now += 28800_000 - 60_000;
  assert.equal(await githubTokenFor(deps, "user-7"), "access-2");
  assert.equal(state.calls[1].grant_type, "refresh_token");
  assert.equal(state.calls[1].refresh_token, "refresh-1");
  assert.equal(await githubTokenFor(deps, "user-7"), "access-2");
});

test("losing a refresh race uses the winner's token", async () => {
  const { deps, state, tokens } = await setup();
  await signIn(deps);
  state.now += 28800_000;
  state.refuse = true;
  const winner = {
    access_enc: await deps.sealer.seal("winner", "user-7"),
    refresh_enc: await deps.sealer.seal("r", "user-7"),
    access_expires_at: new Date(state.now + 3600_000).toISOString(),
    refresh_expires_at: new Date(state.now + 9e9).toISOString(),
  };
  const real = deps.store.getTokens;
  let reads = 0;
  deps.store.getTokens = async (u) => { if (++reads === 2) tokens.set(u, winner); return real(u); };
  assert.equal(await githubTokenFor(deps, "user-7"), "winner");
});

test("a dead refresh token asks for a new sign-in", async () => {
  const { deps, state } = await setup();
  await signIn(deps);
  state.now += 28800_000;
  state.refuse = true;
  await assert.rejects(() => githubTokenFor(deps, "user-7"), (e: unknown) => e instanceof AuthError && e.code === "unauthenticated");
  await assert.rejects(() => githubTokenFor(deps, "nobody"), /sign in/);
});

test("a refused refresh waits for the request that won to save its tokens", async () => {
  const { deps, state, tokens } = await setup();
  await signIn(deps);
  state.now += 28800_000;
  state.refuse = true;
  const winner = {
    access_enc: await deps.sealer.seal("winner", "user-7"),
    refresh_enc: await deps.sealer.seal("r", "user-7"),
    access_expires_at: new Date(state.now + 3600_000).toISOString(),
    refresh_expires_at: new Date(state.now + 9e9).toISOString(),
  };
  state.onWait = () => void (state.waited >= 1_000 && tokens.set("user-7", winner));
  assert.equal(await githubTokenFor(deps, "user-7"), "winner");
});

test("an outage at GitHub doesn't sign anyone out", async () => {
  const { deps, state } = await setup();
  await signIn(deps);
  state.now += 28800_000;
  const isOutage = (e: unknown) => e instanceof AuthError && e.code === "github_error";
  state.outage = new Response("<html>Unicorn</html>", { status: 503 });
  await assert.rejects(() => githubTokenFor(deps, "user-7"), isOutage);
  state.outage = Response.json({ error: "incorrect_client_credentials" });
  await assert.rejects(() => githubTokenFor(deps, "user-7"), isOutage);
  deps.fetch = async () => { throw new TypeError("offline"); };
  await assert.rejects(() => githubTokenFor(deps, "user-7"), isOutage);
  assert.equal(state.waited, 0);
});

test("a request refused because the token was refreshed elsewhere goes out again with the new one", async () => {
  let stored = "old";
  const sent: string[] = [];
  const send = (async (_url: unknown, init?: RequestInit) => {
    const token = new Headers(init?.headers).get("Authorization")!;
    sent.push(`${init?.method} ${token}`);
    return new Response(null, { status: token === "Bearer new" ? 200 : 401 });
  }) as typeof fetch;
  const get = withNewestToken(send, async () => stored);
  const ask = (method: string) => get("https://x.test", { method, headers: { Authorization: "Bearer old" } });
  assert.equal((await ask("GET")).status, 401, "revoked for real: tried once");
  stored = "new";
  assert.equal((await ask("POST")).status, 200);
  assert.equal((await ask("GET")).status, 200);
  assert.deepEqual(sent, ["GET Bearer old", "POST Bearer old", "POST Bearer new", "GET Bearer new"]);
});

test("whose session it says it is comes from the token, and anything odd gives nobody", () => {
  const id = "0b9a8c1e-1111-4222-8333-444455556666";
  const token = (body: unknown) => `h.${Buffer.from(JSON.stringify(body)).toString("base64url")}.s`;
  assert.equal(claimedUser(token({ sub: id, name: "ümlaut?>" })), id);
  for (const each of ["", "a.b", "a.%%%.c", token(null), token({}), token({ sub: 7 }), token({ sub: "x,user_id.neq.y" })]) assert.equal(claimedUser(each), null, each);
});

test("a sealed value can't be moved to another user, and the key is checked", async () => {
  const sealer = await makeSealer(KEY);
  const sealed = await sealer.seal("secret", "a");
  assert.equal(await sealer.open(sealed, "a"), "secret");
  await assert.rejects(() => sealer.open(sealed, "b"));
  await assert.rejects(() => makeSealer("dG9vIHNob3J0"), /32 bytes/);
});
