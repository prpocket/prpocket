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

/** A crash can print a whole minified file as one line, which would push out everything that matters. */
const MAX_LINE = 400;

function linesToError(log: string): string[] {
  const lines = tidy(log.replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/gm, "")).split("\n");
  const error = lines.findIndex((l) => l.startsWith("##[error]"));
  const end = error < 0 ? lines.length : error + 1;
  return lines.slice(0, end).filter((l) => !/^##\[(group|endgroup|debug)\]/.test(l)).map((l) => (l.length > MAX_LINE ? `${l.slice(0, MAX_LINE)}…` : l));
}

/** The part of a job's log that leads up to its first error. */
export const logBeforeError = (log: string): string | null => linesToError(log).join("\n").slice(-MAX_LOG).trim() || null;

/** How far before the error its cause can be. */
const LOOK_BACK = 80;
/** The code was built or tested, and found wrong. Then nothing else that the log mentions is the cause. */
const CODE_FAILED =
  /\bAssertionError\b|^\s*(FAIL|✕|✗|×|●)\s|\b[1-9]\d* (tests? )?(failed|failing)\b|\bTests?:\s+[1-9]\d* failed|\berror TS\d+|:\d+:\d+:? error\b|\bSyntaxError\b|✖ \d+ problems?|There were failing tests|Compilation (failed|error)/im;
const FETCHING = /download|fetch|request failed|pull(ing)? |registry|clon(e|ing)|install|resolv|curl|wget|artifact|npm (ERR!|error)|getaddrinfo/i;
/** Something was tried again after these. */
const NOT_FINAL = /\bwarn|\bretry|\bretrying|attempt \d/i;
const CAUSES: [RegExp, string][] = [
  [/status code 429|\b429 Too Many Requests|too ?many ?requests|exceeded (its |the |a )?rate limits?|rate limit exceeded/i, "a download was refused, because its server had too many requests"],
  [/status code 50[0234]\b|\b50[234] (Bad Gateway|Service Unavailable|Gateway Time-?out)|\b500 Internal Server Error/i, "a server it downloads from had a problem"],
  [/\b(ETIMEDOUT|ECONNRESET|EAI_AGAIN|ENOTFOUND)\b|Could not resolve host|Temporary failure in name resolution|Connection (reset by peer|timed out)|TLS handshake timeout|Read timed out/i, "a download lost its connection"],
];
const MACHINE = /runner has received a shutdown signal|runner lost communication|lost communication with the server/i;

/** Why a check failed when that was not the code, to put after "failed because". Null when nothing clearly says so. */
export function outsideCause(log: string): string | null {
  const lines = linesToError(log).slice(-LOOK_BACK);
  if (MACHINE.test(lines.join("\n"))) return "GitHub's own machine stopped halfway";
  if (CODE_FAILED.test(lines.join("\n"))) return null;
  // The last one is the closest to the error.
  for (let i = lines.length - 1; i >= 0; i--) {
    const cause = NOT_FINAL.test(lines[i]) ? undefined : CAUSES.find(([pattern]) => pattern.test(lines[i]));
    if (cause && FETCHING.test(lines.slice(Math.max(0, i - 3), i + 4).join("\n"))) return cause[1];
  }
  return null;
}

/** Steps that only get the machine ready. None of the pull request's own code has run by then. */
export const isPreparing = (step: string): boolean =>
  /^(Set up job|Initialize containers|(Run )?actions\/(checkout|setup-[\w-]+)(@\S+)?|Check ?out( [\w ]+)?|Set ?up (Node(\.js)?|Java|JDK|Python|Go|Ruby|PHP|Rust|\.NET|pnpm|Bun)\b.*)$/i.test(step.trim());
