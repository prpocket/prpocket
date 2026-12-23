// Two tries at the same task, side by side in words.
import { TESTS_LABEL } from "./history.ts";
import { isActive } from "./logic.ts";
import { modelLabel } from "./models.ts";
import type { RunDiff, RunView } from "./types.ts";

export interface Try {
  run: RunView;
  diff: RunDiff;
}

/** Whether both are finished, so there is something to compare. */
export const canCompare = (run: RunView): boolean => {
  const finished = (state: RunView["state"]) => state === "staged" || state === "aside";
  return run.other !== undefined && finished(run.state) && finished(run.other.state);
};

/** What the page of one try says about the other. */
export function otherLine({ state, other }: RunView): string {
  if (!other) return "";
  if (state !== "staged" && state !== "aside") return "Your first try is kept. It comes back if this one fails or you discard it.";
  if (isActive(other.state) && other.state !== "staged") return "Claude is working on another try. You can compare them when it is done.";
  return state === "aside" ? "This one is set aside. Compare it with the other, then push the better one." : "You have two tries. Compare them, then push the better one.";
}

/** The older one first, whichever is current now. */
export const inOrder = (a: RunView, b: RunView): [RunView, RunView] => (Date.parse(a.createdAt) <= Date.parse(b.createdAt) ? [a, b] : [b, a]);

const files = (n: number): string => `${n} ${n === 1 ? "file" : "files"}`;

function asked({ report }: RunView): string {
  const items = report?.items ?? [];
  return items.length === 0 ? "Not said" : `${items.filter((i) => i.status === "done").length} of ${items.length}`;
}

/** The rows of the table. A row where both say the same is worth less, so the screen can show it quieter. */
export function facts(first: Try, second: Try): { label: string; values: [string, string]; same: boolean }[] {
  const row = (label: string, value: (one: Try) => string) => {
    const values: [string, string] = [value(first), value(second)];
    return { label, values, same: values[0] === values[1] };
  };
  const lines = ({ diff }: Try) => diff.files.reduce(([a, d], f) => [a + f.additions, d + f.deletions], [0, 0]);
  return [
    row("Model", ({ run }) => modelLabel(run) ?? "Automatic"),
    row("Done of what you asked", ({ run }) => asked(run)),
    row("Tests", ({ run }) => (run.report?.tests ? TESTS_LABEL[run.report.tests.result].replace("Tests ", "") : "Not said")),
    row("To check", ({ run }) => String(run.report?.unsure.length ?? 0)),
    row("Changed", ({ diff }) => `${files(diff.files.length)}${diff.truncated ? " or more" : ""}`),
    row("Lines", (one) => lines(one).map((n, i) => `${i ? "−" : "+"}${n}`).join(" ")),
  ];
}

/** Which files only one of them touches. Null when they touch the same ones, or when that can't be known. */
export function onlyIn(first: Try, second: Try): { first: string[]; second: string[] } | null {
  if (first.diff.truncated || second.diff.truncated) return null;
  const paths = [first, second].map(({ diff }) => new Set(diff.files.map((f) => f.path)));
  const missing = (from: Set<string>, other: Set<string>) => [...from].filter((p) => !other.has(p)).sort();
  const found = { first: missing(paths[0], paths[1]), second: missing(paths[1], paths[0]) };
  return found.first.length + found.second.length > 0 ? found : null;
}

/** Both changed the same lines in the same way. */
export const sameChange = (first: Try, second: Try): boolean => {
  const all = ({ diff }: Try) => (diff.truncated ? null : JSON.stringify(diff.files.map((f) => [f.path, f.patch]).sort()));
  return all(first) !== null && all(first) === all(second);
};
