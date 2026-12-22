/** The errors in docs/API.md §5 that are not about signing in. */
export class ApiError extends Error {
  readonly code: "not_found" | "rate_limited" | "github_error" | "invalid_request";
  /** Seconds, sent as Retry-After. */
  readonly retryAfter?: number;
  constructor(code: ApiError["code"], message: string, retryAfter?: number) {
    super(message);
    this.code = code;
    this.retryAfter = retryAfter;
  }
  get status(): number {
    return { not_found: 404, rate_limited: 429, github_error: 502, invalid_request: 400 }[this.code];
  }
}
