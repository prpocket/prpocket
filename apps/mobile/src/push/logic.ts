/** What can be turned off, in the words of Settings, and in its order. */
const CHOICES: [kind: string, label: string][] = [
  ["claude", "Claude finishes"],
  ["comments", "Someone comments or asks for changes"],
  ["reviews", "There is something for you to review"],
  ["checks", "A check fails"],
  ["conflicts", "There is a merge conflict"],
  ["approvals", "Your pull request is approved"],
];

/** The switches to show: those that both this app and the backend know. */
export const shownChoices = (choices: Record<string, boolean>) =>
  CHOICES.filter(([kind]) => typeof choices[kind] === "boolean").map(([kind, label]) => ({ kind, label, on: choices[kind] }));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The page a tapped notification opens. Ids are checked, so nothing else can be opened. */
export function pathOf(data: unknown): `/pr/${string}` | `/run/${string}` | `/team/${string}` | "/inbox" | null {
  const { kind, prId, runId, teamId } = (typeof data === "object" && data !== null ? data : {}) as { kind?: unknown; prId?: unknown; runId?: unknown; teamId?: unknown };
  // It stands for news of several pull requests, and those are all there.
  if (kind === "several") return "/inbox";
  if (typeof teamId === "string" && UUID.test(teamId)) return `/team/${teamId}`;
  if (typeof runId === "string" && UUID.test(runId)) return `/run/${runId}`;
  if (typeof prId === "string" && UUID.test(prId)) return `/pr/${prId}`;
  return null;
}
