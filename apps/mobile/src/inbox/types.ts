// Copied from docs/API.md section 3.
export type Badge = "needs_reply" | "ci_failing" | "conflict" | "bot_review" | "approved" | "ci_waiting" | "stale";

export interface RunStage {
  label: string;
  state: "waiting" | "running" | "done" | "failed";
  startedAt?: string;
  seconds?: number;
}

export interface RunView {
  id: string;
  state: "queued" | "running" | "staged" | "confirmed" | "failed" | "unknown" | "discarded";
  instruction: string;
  stagedSha?: string;
  reason?: string;
  logUrl?: string;
  /** Live progress. Only GET /runs/:id sends it. */
  stages?: RunStage[];
  createdAt: string;
}

export interface PrSummary {
  id: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  badges: Badge[];
  updatedAt: string;
  activeRun?: RunView;
}

export interface PrThread {
  id: string;
  author: string;
  isBot: boolean;
  body: string;
  path?: string;
  line?: number;
  url: string;
  at: string;
}

export interface PrCheck {
  name: string;
  state: "passed" | "failed" | "running" | "waiting_approval";
  url: string;
}

export interface SetupReport {
  ready: boolean;
  /** The workflow works, but a newer one is available. */
  outdated?: boolean;
  checks: { id: string; status: "ok" | "missing" | "unknown"; message: string }[];
}

export interface Reviewer {
  login: string;
  isBot: boolean;
  state: "requested" | "approved" | "changes_requested" | "commented" | "dismissed";
}

export interface RunDiff {
  stagedSha: string;
  files: { path: string; patch?: string; additions: number; deletions: number; note?: string }[];
  /** Set when Claude merged the project's code. `files` then has only those that needed a decision. */
  merge?: { from: string; otherFiles: number };
  truncated: boolean;
  compareUrl: string;
}

export interface PrDetail extends PrSummary {
  headSha: string;
  /** The description, as GitHub Markdown. */
  body: string;
  baseBranch: string;
  /** Commits on the base branch that this PR lacks. */
  behindBy?: number;
  reviewers: Reviewer[];
  latestRun?: RunView;
  head: { owner: string; repo: string; branch: string };
  threads: PrThread[];
  checks: PrCheck[];
  setup: SetupReport;
}

export interface PrPage {
  items: PrSummary[];
  nextCursor?: string;
  syncedAt: string;
}

export interface PrSource {
  list(cursor?: string): Promise<PrPage>;
  get(id: string): Promise<PrDetail>;
  /** Asks the backend to fetch from GitHub again. */
  refresh(): Promise<void>;
  /** `requestKey` is reused on a retry, so Claude is never started twice. `includeFailures` adds the failing checks' output. */
  startRun(prId: string, instruction: string, requestKey: string, includeFailures?: boolean): Promise<RunView>;
  /** Opens a PR in the user's fork that adds the workflow Claude runs in. */
  openSetup(prId: string): Promise<{ url: string; check: string | null }>;
  /** Merges the original project's latest code into the PR's branch. False when it was already there. */
  updateBranch(prId: string): Promise<{ updated: boolean }>;
  getRun(id: string): Promise<RunView>;
  getDiff(id: string): Promise<RunDiff>;
  /** Pushes the commit the user reviewed to the PR. */
  confirmRun(id: string, stagedSha: string): Promise<RunView>;
  discardRun(id: string): Promise<RunView>;
}
