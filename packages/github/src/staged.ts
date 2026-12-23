// What Claude's commits amount to: one commit in the user's name, and the files
// a merge needed a decision on.

export interface CommitNode {
  sha: string;
  tree: string;
  parents: string[];
  message: string;
}

/** A pull request's own commit, with what tells whose work it is. */
export interface BranchCommit extends CommitNode {
  /** The author's GitHub login, or null when the email belongs to no account. */
  login: string | null;
  email: string;
}

export interface ChangedFile {
  path: string;
  additions: number;
  deletions: number;
  patch?: string;
  status?: string;
  sha?: string;
  /** Its name before, for a renamed or copied file. */
  from?: string;
}

/** What the size and the patch of a file don't show. */
export function noteFor({ from, status, note }: ChangedFile & { note?: string }): { note?: string } {
  const moved = from === undefined ? undefined : `${status === "copied" ? "Copied" : "Renamed"} from ${from}.`;
  const said = [moved, note].filter(Boolean).join(" ");
  return said ? { note: said } : {};
}

const CREDIT = /^\s*(co-authored-by:.*(claude|anthropic)|.*generated with \[?claude code).*$/i;

/** One message for all the commits, oldest first, without the lines that credit Claude. */
export function messageFor(commits: Pick<CommitNode, "message">[]): string {
  const messages = commits.map(({ message }) =>
    message.split(/\r?\n/).filter((line) => !CREDIT.test(line)).join("\n").trim(),
  ).filter(Boolean);
  if (messages.length < 2) return messages[0] ?? "Update";
  const [first, ...rest] = messages.map((m) => m.split("\n")[0]);
  return `${first}\n\n${rest.map((line) => `- ${line}`).join("\n")}`;
}

// Line numbers, and the function name after them, shift without the change differing.
const hunks = (patch: string): string => patch.replace(/^@@.*$/gm, "@@");

function unchanged(before: ChangedFile | undefined, after: ChangedFile | undefined): boolean {
  if (!before || !after || before.status !== after.status) return false;
  if (before.status === "added" && before.sha !== undefined && before.sha === after.sha) return true;
  return before.patch !== undefined && after.patch !== undefined && hunks(before.patch) === hunks(after.patch);
}

/**
 * The files where a merge did more than put two sets of changes together.
 *
 * `before` is what the PR changed relative to the merged-in branch, `after` is what
 * it changes now, and `full` is everything the merge did to the PR branch. Where the
 * PR's own change to a file reads the same before and after, nothing was decided.
 * Anything uncertain counts as decided, so it is shown.
 */
export function decidedFiles(before: ChangedFile[], after: ChangedFile[], full: ChangedFile[]): (ChangedFile & { note?: string })[] {
  const old = new Map(before.map((f) => [f.path, f]));
  const now = new Map(after.map((f) => [f.path, f]));
  const all = new Map(full.map((f) => [f.path, f]));
  const paths = [...new Set([...old.keys(), ...now.keys()])].sort();
  return paths.filter((path) => !unchanged(old.get(path), now.get(path))).map((path) => {
    const file = all.get(path);
    if (file) return now.has(path) ? file : { ...file, note: "This PR's own change to this file is gone after the merge." };
    // The merge left the PR's version alone, so the other side's change may be missing.
    const kept = now.get(path) ?? old.get(path)!;
    return { ...kept, note: "The PR's version was kept as it was. This compares it with the latest code." };
  });
}
