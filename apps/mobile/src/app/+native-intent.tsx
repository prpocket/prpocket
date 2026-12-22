import { isAuthRedirect } from "../auth/flow";

// Android also hands prpocket://auth?code=... to the router. The sign-in already in
// progress reads the code, so the router must not navigate. On a cold start there is
// no sign-in to resume: open the app normally.
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  if (!isAuthRedirect(path)) return path;
  return initial ? "/" : null;
}
