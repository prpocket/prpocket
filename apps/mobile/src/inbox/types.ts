// Copied from docs/API.md section 3.
export type Badge = "needs_reply" | "ci_failing" | "conflict" | "approved" | "ci_waiting" | "stale";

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

export interface PrPage {
  items: PrSummary[];
  nextCursor?: string;
  syncedAt: string;
}

export interface PrSource {
  list(cursor?: string): Promise<PrPage>;
  /** Asks the backend to fetch from GitHub again. */
  refresh(): Promise<void>;
}
