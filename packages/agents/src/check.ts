/** Title of the message in which the workflow passes on what the project's own check said. */
export const CHECK_TITLE = "PRPocket check";

/** What the project's check said about a finished change: a machine's result, not an AI's word. */
export interface CheckResult {
  state: "passed" | "failed" | "not-run";
  /** It failed before the change as well. */
  older?: boolean;
  /** Why it did not run. */
  reason?: "too-long" | "not-installed" | "unknown";
  /** The last lines it printed, when it didn't pass. Written by the project's code, so never more than text. */
  output?: string;
}

const RESULTS: Record<string, CheckResult> = {
  passed: { state: "passed" },
  failed: { state: "failed" },
  "failed-before": { state: "failed", older: true },
  "too-long": { state: "not-run", reason: "too-long" },
  "not-installed": { state: "not-run", reason: "not-installed" },
};

/** Reads the message. It only counts for the commit it was about. */
export function readCheck(note: string | null, commitSha: string): CheckResult {
  const [, name, sha, rest] = /^([a-z-]+) ([0-9a-f]{40})(?:\n([\s\S]*))?$/.exec(note ?? "") ?? [];
  const result = name && Object.hasOwn(RESULTS, name) && sha === commitSha ? RESULTS[name] : null;
  if (!result) return { state: "not-run", reason: "unknown" };
  const output = rest?.trim();
  return { ...result, ...(output && result.state !== "passed" ? { output } : {}) };
}
