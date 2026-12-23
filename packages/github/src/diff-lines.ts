// Which lines of a file's patch a review comment can be on.

/** LEFT is the file as it was, RIGHT is the file as the pull request makes it. */
export type DiffSide = "LEFT" | "RIGHT";

export interface LineComment {
  path: string;
  line: number;
  side: DiffSide;
  body: string;
}

export const lineKey = (side: DiffSide, line: number): string => `${side}:${line}`;

/** Every line GitHub's patch shows, as `lineKey` writes it. An unchanged line is on both sides. */
export function linesOf(patch: string): Set<string> {
  const found = new Set<string>();
  let before = 0;
  let after = 0;
  for (const line of patch.split("\n")) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      before = Number(hunk[1]);
      after = Number(hunk[2]);
      continue;
    }
    if (line.startsWith("-") || line.startsWith(" ")) found.add(lineKey("LEFT", before++));
    if (line.startsWith("+") || line.startsWith(" ")) found.add(lineKey("RIGHT", after++));
  }
  return found;
}
