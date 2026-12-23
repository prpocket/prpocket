import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { authStartUrl, codeFromRedirect, isAuthRedirect, sessionExpired, sessionIn, toBase64Url, verifierFrom } from "./flow.ts";

test("reads the code from the app redirect", () => {
  assert.equal(codeFromRedirect("prpocket://auth?code=abc_-123"), "abc_-123");
  assert.equal(codeFromRedirect("prpocket://auth/?code=abc#"), "abc");
});

test("rejects other addresses and empty codes", () => {
  for (const address of [
    "prpocket://auth",
    "prpocket://auth?code=",
    "prpocket://other?code=abc",
    "prpocket://authx?code=abc",
    "https://example.com/auth?code=abc",
    "",
  ]) {
    assert.equal(codeFromRedirect(address), null, address);
  }
});

test("verifier and challenge are unpadded base64url, as the backend expects", () => {
  const verifier = verifierFrom(new Uint8Array(32).fill(251));
  assert.match(verifier, /^[A-Za-z0-9_-]{43}$/);
  const challenge = toBase64Url(createHash("sha256").update(verifier).digest("base64"));
  assert.equal(challenge, createHash("sha256").update(verifier).digest("base64url"));
});

test("builds the auth-start address", () => {
  assert.equal(authStartUrl("https://x.supabase.co", "abc"), "https://x.supabase.co/functions/v1/auth-start?challenge=abc");
});

test("knows when the saved session must be renewed before use", () => {
  const now = 1_800_000_000_000;
  const saved = (seconds: number) => JSON.stringify({ expires_at: now / 1000 + seconds });
  assert.equal(sessionExpired(saved(3600), now), false);
  for (const each of [saved(60), saved(-10), null, "not json", "{}", "null"]) assert.equal(sessionExpired(each, now), true, String(each));
});

test("an expired session still says who is signed in, and a damaged one nobody", () => {
  const session = { access_token: "a", refresh_token: "r", expires_at: 1, user: { id: "u" } };
  assert.equal(sessionIn(JSON.stringify(session))?.user.id, "u");
  for (const each of [null, "", "{", "null", "[]", JSON.stringify({ ...session, refresh_token: "" }), JSON.stringify({ ...session, user: null })]) {
    assert.equal(sessionIn(each), null, String(each));
  }
});

test("recognises the sign-in redirect so the router ignores it", () => {
  for (const path of ["prpocket://auth?code=a", "auth?code=a", "/auth", "prpocket://auth/"]) assert.ok(isAuthRedirect(path), path);
  for (const path of ["/", "prpocket://", "authors", "prpocket://pr/auth"]) assert.ok(!isAuthRedirect(path), path);
});
