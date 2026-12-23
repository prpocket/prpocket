// Comments on lines of a diff, sent together with a review.
import { type LineComment, lineKey, linesOf } from "../../../packages/github/src/diff-lines.ts";
import { ApiError } from "./errors.ts";

export const MAX_COMMENTS = 50;
export const MAX_LINE_COMMENT = 5_000;

const bad = (message: string) => new ApiError("invalid_request", message);

export function readLineComments(value: unknown): LineComment[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw bad("comments must be a list");
  if (value.length > MAX_COMMENTS) throw bad(`A review can have up to ${MAX_COMMENTS} comments on lines. Post some of them in a second review.`);
  return value.map((item: unknown) => {
    const { path, line, side, body } = (item ?? {}) as Record<string, unknown>;
    if (typeof path !== "string" || !path || !Number.isInteger(line) || (line as number) < 1 || (side !== "LEFT" && side !== "RIGHT") || typeof body !== "string") {
      throw bad("each comment needs path, line, side (LEFT or RIGHT) and body");
    }
    const words = body.trim();
    if (!words) throw bad(`Your comment on ${path} line ${line} is empty.`);
    if (words.length > MAX_LINE_COMMENT) throw bad(`Your comment on ${path} line ${line} is too long. Keep it under ${MAX_LINE_COMMENT} characters.`);
    return { path, line: line as number, side, body: words };
  });
}

/** Refuses a comment on a line that the files the user read don't show. */
export function checkLines(comments: readonly LineComment[], files: readonly { path: string; patch?: string }[]): void {
  const patches = new Map(files.map((f) => [f.path, f.patch]));
  const shown = new Map<string, Set<string>>();
  for (const { path, side, line } of comments) {
    const lines = shown.get(path) ?? linesOf(patches.get(path) ?? "");
    shown.set(path, lines);
    if (!lines.has(lineKey(side, line))) throw bad(`Line ${line} of ${path} is not part of this change, so GitHub can't show a comment there.`);
  }
}
