/** One step of a workflow job, as GitHub reports it. */
export interface JobStep {
  name: string;
  status: string;
  conclusion: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

/** What a run is doing, in the user's terms. */
export interface Stage {
  label: string;
  state: "waiting" | "running" | "done" | "failed";
  startedAt?: string;
  /** Once it has ended. */
  seconds?: number;
}

const STAGES: [label: string, step: RegExp][] = [
  ["Starting a machine", /^set up job$/i],
  ["Getting your code", /checkout|starting commit|original project/i],
  ["Preparing the project", /setup-(node|java)|install/i],
  ["Making the change", /claude-code-action/i],
  ["Checking the result", /closing message|reached the staging/i],
];

/** Steps grouped into stages. Clean-up steps, which GitHub names "Post ...", are left out. */
export function stagesOf(steps: readonly JobStep[]): Stage[] {
  const groups = STAGES.map(([label, pattern]) => ({
    label,
    steps: steps.filter((s) => pattern.test(s.name) && !/^post /i.test(s.name) && s.conclusion !== "skipped" && s.startedAt),
  }));
  const furthest = groups.reduce((last, g, i) => (g.steps.length > 0 ? i : last), -1);
  return groups.flatMap(({ label, steps: own }, i): Stage[] => {
    // Passed over: this project has no such stage.
    if (own.length === 0 && i < furthest) return [];
    if (own.length === 0) return [{ label, state: i === 0 && furthest < 0 ? "running" : "waiting" }];
    const startedAt = own[0].startedAt!;
    const ended = own.every((s) => s.status === "completed");
    const failed = own.some((s) => s.conclusion === "failure" || s.conclusion === "cancelled" || s.conclusion === "timed_out");
    if (!ended) return [{ label, state: "running", startedAt }];
    const seconds = Math.max(0, Math.round((Date.parse(own[own.length - 1].completedAt ?? startedAt) - Date.parse(startedAt)) / 1000));
    return [{ label, state: failed ? "failed" : "done", startedAt, seconds }];
  });
}
