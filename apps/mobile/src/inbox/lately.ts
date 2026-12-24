// What became of runs since a list was read, so that no list shows an older state than the page of the run did.
import { isWorking } from "./history.ts";
import type { Seen } from "./known.ts";
import { isActive } from "./logic.ts";
import type { PrSummary, RunHistory, RunLine, RunView } from "./types.ts";

/** By id, in the order it happened. `at`: when the run was first seen in its state. */
export type SeenRuns = ReadonlyMap<string, Seen<RunView>>;

const MOST = 50;

/** The same map when this says nothing new, so that a run that only works on doesn't redraw every list. */
export function addRun(runs: SeenRuns, run: RunView, at: number): SeenRuns {
  const last = runs.get(run.id);
  if (last && (last.at > at || last.value.state === run.state)) return runs;
  const next = new Map(runs);
  next.delete(run.id);
  next.set(run.id, { value: run, at });
  if (next.size > MOST) next.delete(next.keys().next().value!);
  return next;
}

function withRun(pr: PrSummary, run: RunView): PrSummary {
  const { activeRun, ...rest } = pr;
  if (isActive(run.state)) {
    const newer = !activeRun || activeRun.id === run.id || Date.parse(run.createdAt) > Date.parse(activeRun.createdAt);
    return newer ? { ...pr, activeRun: run } : pr;
  }
  // A follow-up that was pushed took the change before it along.
  const ended = activeRun && (activeRun.id === run.id || (run.state === "confirmed" && run.replaces === activeRun.id));
  return ended ? rest : pr;
}

/** Rows of a list that was asked for at `asked`. The server only tells of changes there, not of questions. */
export function withRuns(items: readonly PrSummary[], runs: SeenRuns, asked: number): PrSummary[] {
  // Whether a team's change is ready to read depends on the team, which only the server knows.
  const since = [...runs.values()].filter(({ value: run, at }) => at >= asked && run.mode !== "ask" && !(run.team && isActive(run.state)));
  return items.map((pr) => since.reduce((row, { value: run }) => (run.prId === pr.id ? withRun(row, run) : row), pr));
}

/** The same for the history. A change that became ready waits, and one that was pushed or discarded no longer does. */
export function movedOn<T extends Pick<RunHistory, "waiting" | "working" | "items">>(history: T, runs: SeenRuns, asked: number): T {
  const now = (line: RunLine): RunLine => {
    const seen = runs.get(line.id);
    return seen && seen.at >= asked ? { ...line, state: seen.value.state } : line;
  };
  const { waiting, working, items } = history;
  const open = [...(waiting ?? []), ...(working ?? [])].map(now);
  return {
    ...history,
    ...(waiting ? { waiting: open.filter((run) => run.state === "staged") } : {}),
    ...(working ? { working: open.filter((run) => isWorking(run.state)) } : {}),
    items: items.map(now),
  };
}
