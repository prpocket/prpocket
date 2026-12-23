import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";

import { SERVER_REGION, SUPABASE_URL } from "../config";
import { APP_REDIRECT, authStartUrl, codeFromRedirect, toBase64Url, verifierFrom } from "./flow";
import { supabase } from "./supabase";

/** Runs the whole GitHub sign-in. Resolves quietly if the user closes the browser. */
export async function signInWithGitHub(): Promise<void> {
  const verifier = verifierFrom(Crypto.getRandomBytes(32));
  const challenge = toBase64Url(
    await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, {
      encoding: Crypto.CryptoEncoding.BASE64,
    }),
  );

  const result = await WebBrowser.openAuthSessionAsync(authStartUrl(SUPABASE_URL, challenge), APP_REDIRECT);
  if (result.type !== "success") return;
  const code = codeFromRedirect(result.url);
  if (!code) throw new Error("GitHub sign-in did not return a code. Please try again.");

  const response = await fetch(`${SUPABASE_URL}/functions/v1/auth-exchange`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-region": SERVER_REGION },
    body: JSON.stringify({ code, verifier }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || typeof body?.tokenHash !== "string") {
    throw new Error(body?.error?.message ?? "Sign-in failed. Please try again.");
  }
  const { error } = await supabase.auth.verifyOtp({ token_hash: body.tokenHash, type: "magiclink" });
  if (error) throw new Error(error.message);
}
