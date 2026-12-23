// Looks at GitHub for users whose app is closed, and tells their phones what changed.
import { AuthError } from "./auth.ts";
import { type InboxDeps, refresh, type User } from "./inbox.ts";
import type { TeamNews } from "./news.ts";
import type { Choices } from "./notify.ts";
import { type Notice, prNotices, readTooEarly, runNotice, SIGNED_OUT, teamNotice } from "./push.ts";
import { getRun, type RunDeps } from "./runs.ts";
import type { TeamLine } from "./team-work.ts";

/** How often a user's pull requests are read. Claude's runs are followed on every turn. */
export const INBOX_EVERY_MS = 5 * 60_000;
/** Stop starting on users after this, before the function's own time limit. */
export const BUDGET_MS = 80_000;
/** The part of that for teams, so that a busy day of theirs leaves time for the rest. */
const TEAM_BUDGET_MS = 40_000;
const MAX_RUNS = 5;

export interface WatchStore {
  /** Takes the next user whose turn it is, so that no other call takes them too. */
  takeUser(now: number): Promise<User | null>;
  tokensOf(userId: string): Promise<string[]>;
  forget(tokens: string[]): Promise<void>;
  /** Ids of the runs Claude is still working on, newest first. */
  workingRuns(userId: string): Promise<string[]>;
  choices(userId: string): Promise<Choices>;
}

/** Teams go on with the app closed, also for users without notifications. */
export interface TeamWatch {
  /** Takes the next team that works and whose turn it is, so that no other call takes it too. */
  take(now: number): Promise<{ user: User; id: string } | null>;
  /** `moved`: what it has to tell its user since then. */
  advance(user: User, id: string): Promise<{ team: Pick<TeamLine, "id" | "prId" | "about">; moved?: TeamNews }>;
}

export interface WatchDeps {
  store: WatchStore;
  teams: TeamWatch;
  inbox: (user: User) => InboxDeps;
  runs: (user: User) => RunDeps;
  send: (tokens: string[], notices: Notice[]) => Promise<{ gone: string[] }>;
  now: () => number;
}

export async function watch(deps: WatchDeps): Promise<void> {
  const start = deps.now();
  await moveTeams(deps, start).catch((error) => console.error("could not move the teams on:", error instanceof Error ? error.message : error));
  while (deps.now() - start < BUDGET_MS) {
    const user = await deps.store.takeUser(deps.now());
    if (!user) return;
    try {
      await look(deps, user);
    } catch (error) {
      console.error("could not look for one user:", error instanceof Error ? error.message : error);
    }
  }
}

async function moveTeams({ store, teams, send, now }: WatchDeps, start: number): Promise<void> {
  while (now() - start < TEAM_BUDGET_MS) {
    const next = await teams.take(now());
    if (!next) return;
    const { user, id } = next;
    try {
      const { team, moved } = await teams.advance(user, id);
      if (!moved || !(await store.choices(user.id)).claude.on) continue;
      const tokens = await store.tokensOf(user.id);
      if (tokens.length) await store.forget((await send(tokens, [teamNotice(team, moved)])).gone);
    } catch (error) {
      console.error("could not move a team on:", error instanceof Error ? error.message : error);
    }
  }
}

const signedOut = (error: unknown): boolean =>
  (error instanceof AuthError && error.code === "unauthenticated") || (error as { status?: unknown } | null)?.status === 401;

async function look(deps: WatchDeps, user: User): Promise<void> {
  // Before anything is read: what is read now won't be news again, so a choice made meanwhile counts from the next look.
  const choices = await deps.store.choices(user.id);
  const notices: Notice[] = [];
  let out = false;
  // Each part stands alone: what one finds is sent even if the other fails.
  for (const part of [runsOf, inboxOf]) {
    try {
      notices.push(...(await part(deps, user, choices)));
    } catch (error) {
      if (signedOut(error)) {
        out = true;
        break;
      }
      console.error(`${part.name}:`, error instanceof Error ? error.message : error);
    }
  }
  if (out) notices.push(SIGNED_OUT);
  if (notices.length === 0) return;
  const tokens = await deps.store.tokensOf(user.id);
  const { gone } = await deps.send(tokens, notices);
  // After signing in again the app adds the phone back.
  await deps.store.forget(out ? tokens : gone);
}

async function runsOf(deps: WatchDeps, user: User, choices: Choices): Promise<Notice[]> {
  const ids = (await deps.store.workingRuns(user.id)).slice(0, MAX_RUNS);
  if (ids.length === 0) return [];
  const runs = deps.runs(user);
  const { store } = deps.inbox(user);
  const notices: Notice[] = [];
  for (const id of ids) {
    try {
      const run = await getRun(runs, user.id, id);
      const notice = runNotice(run, await store.getRow(user.id, run.prId));
      // Followed also when nobody wants to hear it, so that it is not news later.
      if (notice && choices.claude.on) notices.push(notice);
    } catch (error) {
      if (signedOut(error)) throw error;
      console.error("could not follow a run:", error instanceof Error ? error.message : error);
    }
  }
  return notices;
}

async function inboxOf(deps: WatchDeps, user: User, choices: Choices): Promise<Notice[]> {
  const inbox = deps.inbox(user);
  const [own, reviews] = await Promise.all([inbox.store.getSyncedAt(user.id, "author"), inbox.store.getSyncedAt(user.id, "reviewer")]);
  // Before the first look there is nothing to compare with. The app takes that one.
  if (!own || deps.now() - Date.parse(own) < INBOX_EVERY_MS) return [];
  const before = await inbox.store.listRows(user.id);
  let failure: unknown;
  try {
    await refresh({ ...inbox, readAgain: (row) => readTooEarly(choices, row) }, user);
  } catch (error) {
    // What was read before the failure is saved and won't be news again, so tell it now.
    failure = error;
  }
  if (signedOut(failure)) throw failure;
  if (failure) console.error("a look at the inbox stopped early:", failure instanceof Error ? failure.message : failure);
  return prNotices(before, await inbox.store.listRows(user.id), reviews, deps.now(), choices);
}
