// Copied from docs/API.md section 3.
export type Badge = "needs_reply" | "ci_failing" | "conflict" | "bot_review" | "approved" | "ci_waiting" | "stale";

export interface RunView {
  id: string;
  state: "queued" | "running" | "staged" | "confirmed" | "failed" | "unknown";
  instruction: string;
  stagedSha?: string;
  reason?: string;
  logUrl?: string;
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
  checks: { id: string; status: "ok" | "missing" | "unknown"; message: string }[];
}

export interface PrDetail extends PrSummary {
  headSha: string;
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
}
