// Choosing labels for an issue or a pull request.
import type { Label } from "./types.ts";

/** What to send: only what the user changed. */
export const labelChange = (on: readonly string[], picked: ReadonlySet<string>): { add: string[]; remove: string[] } => ({
  add: [...picked].filter((name) => !on.includes(name)),
  remove: on.filter((name) => !picked.has(name)),
});

/** Those that match every word, the ones it already has first. */
export function findLabels(all: readonly Label[], on: readonly string[], query: string): Label[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = all.filter(({ name, description = "" }) => words.every((w) => `${name} ${description}`.toLowerCase().includes(w)));
  return [...found.filter((l) => on.includes(l.name)), ...found.filter((l) => !on.includes(l.name))];
}

/** GitHub's six digits as a color, or the fallback. */
export const labelColor = (color: string, fallback: string): string => (/^[\da-f]{6}$/i.test(color) ? `#${color}` : fallback);
