// What the user wants to be notified about. Storage is injected, so it is testable offline.
import { ApiError } from "./errors.ts";
import { type InboxDeps, storedPr, type User } from "./inbox.ts";
import { getRun, type RunDeps } from "./runs.ts";

/** The kinds a user can turn off, as the app names them. */
export const KINDS = ["claude", "comments", "reviews", "checks", "conflicts", "approvals"] as const;
export type Kind = (typeof KINDS)[number];

/** `since`: when it was last turned on again, in milliseconds. 0 when it was never off. */
export type Choices = Record<Kind, { on: boolean; since: number }>;

export interface ChoiceRow {
  kind: string;
  enabled: boolean;
  enabled_at: string | null;
}

/** Everything is on until the user turns it off. */
export function choicesFrom(rows: ChoiceRow[]): Choices {
  const stored = new Map(rows.map((r) => [r.kind, r]));
  const choice = (kind: Kind) => {
    const row = stored.get(kind);
    return { on: row?.enabled ?? true, since: row?.enabled_at ? Date.parse(row.enabled_at) : 0 };
  };
  return Object.fromEntries(KINDS.map((kind) => [kind, choice(kind)])) as Choices;
}

export interface NotifyStore {
  choices(userId: string): Promise<Choices>;
  /** Remembers `at` only when it was off: choosing the same again doesn't make it new. */
  choose(userId: string, kind: Kind, on: boolean, at: number): Promise<void>;
  /** The same for one pull request. */
  mute(userId: string, prId: string, muted: boolean, at: number): Promise<void>;
  /** Ids of the runs Claude is still working on, newest first. */
  workingRuns(userId: string): Promise<string[]>;
}

const viewOf = (choices: Choices) => ({ kinds: Object.fromEntries(KINDS.map((kind) => [kind, choices[kind].on])) as Record<Kind, boolean> });

export async function readChoices(store: Pick<NotifyStore, "choices">, userId: string) {
  return viewOf(await store.choices(userId));
}

export async function choose(deps: { store: NotifyStore; runs: RunDeps; now: () => number }, userId: string, body: { kind?: unknown; on?: unknown }) {
  const { store, runs, now } = deps;
  const kind = KINDS.find((k) => k === body.kind);
  if (!kind || typeof body.on !== "boolean") throw new ApiError("invalid_request", "kind or on is not valid");
  if (kind === "claude" && body.on && !(await store.choices(userId)).claude.on) {
    // Nothing says when a run ended, so those that ended by now are settled first. Then they are not news.
    const settle = (id: string) => getRun(runs, userId, id).catch((error: unknown) => console.error("could not settle a run:", error instanceof Error ? error.message : error));
    await Promise.all((await store.workingRuns(userId)).map(settle));
  }
  await store.choose(userId, kind, body.on, now());
  return readChoices(store, userId);
}

export async function mutePr(store: Pick<NotifyStore, "mute">, inbox: InboxDeps, user: User, id: string, body: { muted?: unknown }): Promise<{ muted: boolean }> {
  if (typeof body.muted !== "boolean") throw new ApiError("invalid_request", "muted must be true or false");
  const row = await storedPr(inbox, user, id);
  await store.mute(user.id, row.id, body.muted, inbox.now());
  return { muted: body.muted };
}
