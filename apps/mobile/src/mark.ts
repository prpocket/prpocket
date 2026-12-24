// The drawing of each AI's mark, as numbers. Our own shapes, on purpose unlike the makers' logos: separate pieces around an open middle.
import type { AgentId } from "./agents.ts";
import { isWorking } from "./inbox/history.ts";
import type { RunView } from "./inbox/types.ts";

export type MarkState = "idle" | "starting" | "working" | "done" | "failed";

/** What the mark beside a run does. */
export const markOf = (state: RunView["state"]): MarkState =>
  state === "queued" ? "starting" : isWorking(state) ? "working" : state === "failed" ? "failed" : state === "discarded" || state === "replaced" ? "idle" : "done";

/** A rounded piece that points away from the middle. Lengths are parts of the mark's size, so the edge is at 0.5. */
export interface Ray {
  /** In degrees, clockwise from the top. */
  angle: number;
  /** From the middle to where it starts. */
  inner: number;
  length: number;
  width: number;
  /** Which part of a wave it is behind, from 0 to 1. */
  delay: number;
}

type Shape = Pick<Ray, "inner" | "length" | "width">;

/** Spreads the shapes evenly over a circle, again and again until there are `count`. `crests` is how many waves go around at once. */
const around = (count: number, crests: number, shapes: Shape[]): Ray[] =>
  Array.from({ length: count }, (_, i) => ({ ...shapes[i % shapes.length]!, angle: (360 / count) * i, delay: ((i * crests) / count) % 1 }));

const dot = (at: number, width: number): Shape => ({ inner: at - width / 2, length: width, width });

export const RAYS: Record<AgentId, readonly Ray[]> = {
  // Nine soft rays: long, short, middle.
  claude: around(9, 1, [{ inner: 0.2, length: 0.29, width: 0.11 }, { inner: 0.2, length: 0.17, width: 0.11 }, { inner: 0.2, length: 0.23, width: 0.11 }]),
  // A ring of dots, large and small.
  codex: around(8, 1, [dot(0.39, 0.19), dot(0.39, 0.13)]),
  // Four bars with a dot between each two, which light up in pairs.
  gemini: around(8, 2, [{ inner: 0.12, length: 0.37, width: 0.13 }, dot(0.33, 0.12)]),
};

const STEPS = 16;
/** Where in one round the values of `waveOf` are. */
export const WAVE_AT: number[] = Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS);

/** One round of a ray between `low` and 1. It ends where it began, so it can repeat without a jump. */
export const waveOf = (delay: number, low: number): number[] => WAVE_AT.map((at) => low + (1 - low) * (0.5 + 0.5 * Math.cos(2 * Math.PI * (at - delay))));

/** When ray `i` of `count` starts and ends appearing, and when all of them fade to begin again. */
export const gatherOf = (i: number, count: number): number[] => {
  const from = 0.02 + (0.55 * i) / count;
  return [0, from, from + 0.12, 0.86, 1];
};
