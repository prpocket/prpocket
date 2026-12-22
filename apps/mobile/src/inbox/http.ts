// The real data source, following docs/API.md sections 4 and 5.
import type { PrDetail, PrPage, PrSource } from "./types.ts";

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export interface HttpOptions {
  supabaseUrl: string;
  /** The current Supabase access token, or null when signed out. */
  getToken(): Promise<string | null>;
  fetch?: typeof fetch;
}

export function httpPrSource({ supabaseUrl, getToken, fetch: send = fetch }: HttpOptions): PrSource {
  async function call(path: string, method: "GET" | "POST"): Promise<unknown> {
    const token = await getToken();
    if (!token) throw new ApiError("unauthenticated", 401, "Please sign in again.");
    let response: Response;
    try {
      response = await send(`${supabaseUrl}/functions/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}` },
      });
    } catch {
      throw new ApiError("network", 0, "Could not reach PRPocket. Check your connection.");
    }
    const body = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    if (!response.ok) {
      const code = body?.error?.code ?? (response.status === 401 ? "unauthenticated" : "unknown");
      const wait = response.headers.get("Retry-After");
      const message =
        code === "rate_limited" && wait
          ? `Too many requests. Try again in ${wait} seconds.`
          : (body?.error?.message ?? `The server answered ${response.status}.`);
      throw new ApiError(code, response.status, message);
    }
    return body;
  }

  return {
    async list(cursor) {
      const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : "";
      const page = (await call(`/prs${query}`, "GET")) as PrPage | null;
      if (!Array.isArray(page?.items)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return page;
    },
    async get(id) {
      const pr = (await call(`/prs/${encodeURIComponent(id)}`, "GET")) as PrDetail | null;
      if (!Array.isArray(pr?.threads) || !Array.isArray(pr.checks)) {
        throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      }
      return pr;
    },
    async refresh() {
      try {
        await call("/prs/refresh", "POST");
      } catch (error) {
        // At most once a minute: the list we already have is recent enough.
        if (!(error instanceof ApiError && error.code === "rate_limited")) throw error;
      }
    },
  };
}
