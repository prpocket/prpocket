// The pure parts of sign-in (docs/API.md section 2). No React Native imports, so Node can test it.
export const APP_REDIRECT = "prpocket://auth";

export const toBase64Url = (base64: string): string =>
  base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const verifierFrom = (bytes: Uint8Array): string => toBase64Url(btoa(String.fromCharCode(...bytes)));

export const authStartUrl = (supabaseUrl: string, challenge: string): string =>
  `${supabaseUrl}/functions/v1/auth-start?challenge=${encodeURIComponent(challenge)}`;

/** The one-time code from `prpocket://auth?code=...`, or null for any other address. */
export function codeFromRedirect(address: string): string | null {
  const [base, query = ""] = address.split("#")[0].split("?");
  if (base !== APP_REDIRECT && base !== `${APP_REDIRECT}/`) return null;
  return new URLSearchParams(query).get("code") || null;
}

/** True for the sign-in redirect, as a full address or as the path Expo Go passes on. */
export const isAuthRedirect = (path: string): boolean => /^(prpocket:\/\/|\/)?auth\/?(\?|#|$)/.test(path);

/** Whether the saved session needs renewing before use. supabase-js renews 90 seconds early. */
export function sessionExpired(saved: string | null, now: number): boolean {
  try {
    return !(JSON.parse(saved ?? "").expires_at * 1000 - now > 90_000);
  } catch {
    return true;
  }
}
