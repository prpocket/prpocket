// The colour behind every page: three soft spots, which can turn into another colour little by little.

/** Red, green, blue and strength. */
export type Spot = readonly [r: number, g: number, b: number, a: number];
export type Glow = readonly [Spot, Spot, Spot];

const PLACES = ["12% -4%", "100% 12%", "60% 104%"] as const;
const REACH = [47, 42, 45] as const;

const between = (from: number, to: number, part: number): number => from + (to - from) * part;

/** `part` goes from 0, which is `from`, to 1. */
export function glowImage(from: Glow, to: Glow, part: number): string {
  return PLACES.map((place, i) => {
    const [r, g, b, a] = [0, 1, 2, 3].map((n) => between(from[i][n], to[i][n], part));
    const rgb = [r, g, b].map(Math.round).join(",");
    return `radial-gradient(circle at ${place}, rgba(${rgb},${a.toFixed(3)}), rgba(${rgb},0) ${REACH[i]}%)`;
  }).join(", ");
}

/** Starts and ends gently. */
export const ease = (part: number): number => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, part)))) / 2;
