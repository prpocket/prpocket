// Proof that a request comes from one run of a workflow: the token GitHub signs for a job.
// https://docs.github.com/en/actions/concepts/security/openid-connect
const ISSUER = "https://token.actions.githubusercontent.com";
const KEYS_URL = `${ISSUER}/.well-known/jwks`;
const MAX_TOKEN = 8_000;
/** Seconds that two clocks may differ. */
const SKEW = 60;
const KEEP_KEYS_MS = 3_600_000;
const ASK_AGAIN_MS = 60_000;

/** What of the token matters here. All of it is signed by GitHub. */
export interface JobClaims {
  repository: string;
  /** Of the workflow's run on GitHub. */
  runId: string;
  /** Who started it, as GitHub's number for them. */
  actorId: string;
  event: string;
  workflowRef: string;
  jobWorkflowRef: string;
}

type Jwk = JsonWebKey & { kid?: string };

/** GitHub's published key with this id, or null if there is none. */
export type KeyFinder = (kid: string) => Promise<Jwk | null>;

/** Remembers the keys for an hour. An unknown id asks again, but not more than once a minute, because anyone can make one up. */
export function githubKeys(deps: { fetch: typeof fetch; now: () => number }): KeyFinder {
  let keys: Jwk[] = [];
  let readAt = -Infinity;
  return async (kid) => {
    const known = () => keys.find((k) => k.kid === kid) ?? null;
    const age = deps.now() - readAt;
    if (age < ASK_AGAIN_MS || (age < KEEP_KEYS_MS && known())) return known();
    const response = await deps.fetch(KEYS_URL, { signal: AbortSignal.timeout(10_000) });
    const found = response.ok ? ((await response.json()) as { keys?: unknown }).keys : null;
    if (!Array.isArray(found)) throw new Error(`GitHub's keys: ${response.status}`);
    keys = found;
    readAt = deps.now();
    return known();
  };
}

function bytes(part: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) throw new Error("not base64url");
  return Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
}

const parsed = (part: string): Record<string, unknown> => {
  const value: unknown = JSON.parse(new TextDecoder().decode(bytes(part)));
  if (typeof value !== "object" || value === null) throw new Error("not an object");
  return value as Record<string, unknown>;
};

/** Null for anything that GitHub did not sign for this audience, or that is out of date. Throws only when GitHub's keys can't be read. */
export async function verifyJobToken(token: string, deps: { key: KeyFinder; audience: string; now: () => number }): Promise<JobClaims | null> {
  const parts = token.split(".");
  if (token.length > MAX_TOKEN || parts.length !== 3) return null;
  let header, claims, signature;
  try {
    [header, claims, signature] = [parsed(parts[0]), parsed(parts[1]), bytes(parts[2])];
  } catch {
    return null;
  }
  // The algorithm is fixed, never taken from the token.
  if (header.alg !== "RS256" || typeof header.kid !== "string") return null;
  const jwk = await deps.key(header.kid);
  if (jwk?.kty !== "RSA") return null;
  const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e }, algorithm, false, ["verify"]);
  if (!(await crypto.subtle.verify(algorithm, key, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`)))) return null;

  const { iss, aud, exp, nbf, iat } = claims;
  const now = deps.now() / 1000;
  if (iss !== ISSUER || aud !== deps.audience) return null;
  if (typeof exp !== "number" || exp <= now - SKEW) return null;
  if (typeof iat !== "number" || iat > now + SKEW) return null;
  if (nbf !== undefined && (typeof nbf !== "number" || nbf > now + SKEW)) return null;
  const text = (name: string): string => (typeof claims[name] === "string" ? (claims[name] as string) : "");
  return {
    repository: text("repository"), runId: text("run_id"), actorId: text("actor_id"), event: text("event_name"),
    workflowRef: text("workflow_ref"), jobWorkflowRef: text("job_workflow_ref"),
  };
}
