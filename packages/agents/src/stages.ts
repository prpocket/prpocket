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
  ["Getting your code", /checkout|starting commit|original project|pull request's code|references|write down/i],
  ["Preparing the project", /setup-(node|java)|^install/i],
  ["Making the change", /claude-code-action|codex-action|run gemini/i],
  ["Checking the result", /closing message|collect the change|save the change|reached the staging/i],
];
/** Only when the project's own check was asked for. */
const TESTING: (typeof STAGES)[number] = ["Running the project's check", /the project's check$/i];

const FAILED = ["failure", "cancelled", "timed_out"];
const isCleanUp = (step: JobStep): boolean => /^post /i.test(step.name);

const MAX_LOGGED = 240;

/**
 * Why a run ended without a result, for when the agent left no message: which step failed, and whether to try again.
 * `logged`: the error that the run left on GitHub. `ask`: it was a question.
 */
export function failureReason(conclusion: string | null, steps: readonly JobStep[], agent = "Claude", { logged, ask = false }: { logged?: string | null; ask?: boolean } = {}): string {
  if (conclusion === "cancelled" || conclusion === "timed_out") {
    return "The run was stopped before it finished. Either someone cancelled it on GitHub, or it took too long.";
  }
  const failed = steps.find((s) => FAILED.includes(s.conclusion ?? "") && !isCleanUp(s));
  if (!failed) return "The run failed, and GitHub did not say at which step. Its log on GitHub may say why.";
  if (/default branch/i.test(failed.name)) {
    return `This pull request comes from your fork's default branch, and ${agent} doesn't work on that one. Open it from another branch.`;
  }
  if (/references/i.test(failed.name)) {
    return `The pictures you added could not be fetched, so ${agent} did not start and nothing was changed. PRPocket has deleted them. Add them again and try once more.`;
  }
  const [making, checking] = STAGES.slice(-2).map(([, pattern]) => pattern);
  if (making.test(failed.name)) {
    const line = logged?.split("\n")[0].replace(/^Action failed with error:\s*/i, "").trim();
    const stopped = `${agent} stopped with an error while ${ask ? "looking for the answer" : "making the change"}.`;
    return line ? `${stopped} GitHub's log says: ${line.length > MAX_LOGGED ? `${line.slice(0, MAX_LOGGED)}…` : line}` : `${stopped} The log on GitHub may say why.`;
  }
  if (checking.test(failed.name)) return `${agent} finished, but no ${ask ? "answer" : "change"} reached GitHub. The log on GitHub may say why.`;
  const stage = STAGES.find(([, pattern]) => pattern.test(failed.name))?.[0] ?? "Getting ready";
  return `The run failed at "${stage}", in the step "${failed.name}". ${agent} had not started, and nothing was changed. This is often a brief problem on GitHub's side, so try again.`;
}

/** Steps grouped into stages. Clean-up steps, which GitHub names "Post ...", are left out. `checked`: the project's check runs as well. */
export function stagesOf(steps: readonly JobStep[], checked = false): Stage[] {
  const groups = (checked ? [...STAGES, TESTING] : STAGES).map(([label, pattern]) => ({
    label,
    steps: steps.filter((s) => pattern.test(s.name) && !isCleanUp(s) && s.conclusion !== "skipped" && s.startedAt),
  }));
  const furthest = groups.reduce((last, g, i) => (g.steps.length > 0 ? i : last), -1);
  return groups.flatMap(({ label, steps: own }, i): Stage[] => {
    // Passed over: this project has no such stage.
    if (own.length === 0 && i < furthest) return [];
    if (own.length === 0) return [{ label, state: i === 0 && furthest < 0 ? "running" : "waiting" }];
    const startedAt = own[0].startedAt!;
    const ended = own.every((s) => s.status === "completed");
    const failed = own.some((s) => FAILED.includes(s.conclusion ?? ""));
    if (!ended) return [{ label, state: "running", startedAt }];
    const seconds = Math.max(0, Math.round((Date.parse(own[own.length - 1].completedAt ?? startedAt) - Date.parse(startedAt)) / 1000));
    return [{ label, state: failed ? "failed" : "done", startedAt, seconds }];
  });
}
