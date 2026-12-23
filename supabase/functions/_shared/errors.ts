/** The errors in docs/API.md §5 that are not about signing in. */
export class ApiError extends Error {
  readonly code: "not_found" | "rate_limited" | "github_error" | "jira_error" | "invalid_request" | "setup_incomplete" | "run_active" | "branch_moved" | "staged_changed";
  /** Seconds, sent as Retry-After. */
  readonly retryAfter?: number;
  constructor(code: ApiError["code"], message: string, retryAfter?: number) {
    super(message);
    this.code = code;
    this.retryAfter = retryAfter;
  }
  get status(): number {
    return { not_found: 404, rate_limited: 429, github_error: 502, jira_error: 502, invalid_request: 400, setup_incomplete: 409, run_active: 409, branch_moved: 409, staged_changed: 409 }[this.code];
  }
}
