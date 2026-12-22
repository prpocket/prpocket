import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { authStartUrl, codeFromRedirect, isAuthRedirect, toBase64Url, verifierFrom } from "./flow.ts";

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

test("recognises the sign-in redirect so the router ignores it", () => {
  for (const path of ["prpocket://auth?code=a", "auth?code=a", "/auth", "prpocket://auth/"]) assert.ok(isAuthRedirect(path), path);
  for (const path of ["/", "prpocket://", "authors", "prpocket://pr/auth"]) assert.ok(!isAuthRedirect(path), path);
});
