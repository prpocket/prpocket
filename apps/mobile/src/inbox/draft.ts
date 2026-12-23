// A review while it is being written: what it says, and its comments on lines. Nothing here is on GitHub yet.
import { type DiffLine, parsePatch } from "./logic.ts";
import type { LineComment, PrFiles, ReviewEvent } from "./types.ts";

export interface DraftComment extends LineComment {
  /** The line it is on, to show and to find it again. */
  code: string;
  /** Newer commits changed or removed the line. */
  lost?: boolean;
}

export interface Draft {
  event: ReviewEvent | null;
  body: string;
  comments: DraftComment[];
}

export const NO_DRAFT: Draft = { event: null, body: "", comments: [] };

/** The server's limit. */
export const MAX_LINE_COMMENT = 5_000;

/** An empty comment on a line, or null where GitHub allows none. Unchanged lines count as the new version. */
export function commentOn(path: string, { kind, number, text }: DiffLine): DraftComment | null {
  if (!number) return null;
  return { path, line: number, side: kind === "del" ? "LEFT" : "RIGHT", body: "", code: text.replace(/\r$/, "") };
}

/** The same for two comments only when they are on the same line. One that lost its line is on none. */
export const spotOf = ({ path, side, line, lost }: Pick<DraftComment, "path" | "side" | "line" | "lost">): string => `${lost ? "lost" : side}:${line}:${path}`;

/** Adds a comment or changes the one on the same line. One without words is taken out. */
export function putComment(comments: readonly DraftComment[], comment: DraftComment): DraftComment[] {
  const spot = spotOf(comment);
  if (!comment.body.trim()) return comments.filter((c) => spotOf(c) !== spot);
  return comments.some((c) => spotOf(c) === spot) ? comments.map((c) => (spotOf(c) === spot ? comment : c)) : [...comments, comment];
}

export const isUnsent = ({ body, comments }: Draft): boolean => body.trim() !== "" || comments.length > 0;

export const countComments = (n: number): string => `${n} ${n === 1 ? "comment" : "comments"}`;

export const hasSuggestion = (body: string): boolean => /^`{3,}suggestion/m.test(body);

/** GitHub's form for a change the author can accept, starting from the line as it is. */
export function suggest(body: string, code: string): string {
  // The fence has to be longer than any in the line itself.
  const fence = "`".repeat(Math.max(3, ...(code.match(/`+/g) ?? []).map((run) => run.length + 1)));
  return `${body.trim() ? `${body.trimEnd()}\n\n` : ""}${fence}suggestion\n${code}\n${fence}`;
}

/**
 * Finds the comments' lines in a newer version of the change. One stays where the same text still is,
 * or follows it when the file has it only once. Any other is marked as lost, never put on a line the user didn't choose.
 */
export function placeAgain(comments: readonly DraftComment[], files: PrFiles["files"]): DraftComment[] {
  const patches = new Map(files.map((f) => [f.path, f.patch]));
  const taken = new Set<string>();
  return comments.map(({ lost: _, ...comment }) => {
    const { path, side, code } = comment;
    const same = parsePatch(patches.get(path) ?? "").flatMap((line) => {
      const here = commentOn(path, line);
      return here?.side === side && here.code === code ? [here.line] : [];
    });
    const line = same.includes(comment.line) ? comment.line : same.length === 1 ? same[0] : null;
    if (line === null || taken.has(spotOf({ path, side, line }))) return { ...comment, lost: true };
    taken.add(spotOf({ path, side, line }));
    return { ...comment, line };
  });
}

const where = ({ path, line, side }: DraftComment): string => `${path} line ${line}${side === "LEFT" ? " (removed)" : ""}`;

/** One comment as plain text, for when it can't be on its line. */
export const asText = (comment: DraftComment): string => `${where(comment)}:\n${comment.body.trim()}`;

/** Everything the user wrote, to take elsewhere. */
export const draftText = ({ body, comments }: Draft): string => [body.trim(), ...comments.map(asText)].filter(Boolean).join("\n\n");
