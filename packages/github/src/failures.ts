// Turns what a failed check left behind into text short enough to send to Claude.

export interface Annotation {
  level: string;
  path: string;
  line: number | null;
  message: string;
}

const MAX_ERROR = 1_500;
const MAX_LOG = 3_500;

const tidy = (text: string) => text.replace(/\u001b\[[\d;]*[A-Za-z]/g, "").replace(/\r/g, "").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();

/** The distinct errors, without GitHub's own "exit code" line. Null when that is all there was. */
export function errorsIn(annotations: readonly Annotation[]): string | null {
  const seen = new Set<string>();
  const errors: string[] = [];
  for (const a of annotations) {
    const message = tidy(a.message);
    if (a.level !== "failure" || !message || /^Process completed with exit code \d+\.?$/.test(message)) continue;
    // A retried test reports the same first line again.
    const key = `${a.path}\n${message.split("\n")[0].trim()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const where = a.path && a.path !== ".github" ? `${a.path}${a.line ? `:${a.line}` : ""}\n` : "";
    errors.push(where + message.slice(0, MAX_ERROR));
  }
  return errors.length ? errors.join("\n\n") : null;
}

/** The part of a job's log that leads up to its first error. */
export function logBeforeError(log: string): string | null {
  const lines = tidy(log.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/gm, "")).split("\n");
  const error = lines.findIndex((l) => l.startsWith("##[error]"));
  const end = error < 0 ? lines.length : error + 1;
  const text = lines.slice(0, end).filter((l) => !/^##\[(group|endgroup|debug)\]/.test(l)).join("\n");
  return text.slice(-MAX_LOG).trim() || null;
}
