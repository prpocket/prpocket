// "Not now" on the suggestion of the day: which pull requests it leaves out, and until when.
import type { Badge, PrSummary } from "./types.ts";

export interface Later {
  id: string;
  /** Null waits until something changes. */
  until: number | null;
  /** How the pull request was then. */
  updatedAt: string;
  badges: string[];
}

export interface LaterChoice {
  label: string;
  until: number | null;
}

/** The phone's safe storage is meant for small things. */
export const MAX_LATER = 20;
const HOUR = 3_600_000;
const MORNING = 8;
/** No choice is further away, so more means that the phone's clock was wrong. */
const FURTHEST = 8 * 24 * HOUR;
/** A new one of these can't wait, whatever the user chose before. */
const URGENT: Badge[] = ["needs_reply", "ci_failing", "conflict"];

/** Eight in the morning on the user's own clock, also when the clocks change in between. */
function morningIn(now: number, days: number): number {
  const day = new Date(now);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + days, MORNING).getTime();
}

export function laterChoices(now: number): LaterChoice[] {
  const soon = now + 4 * HOUR;
  const toMonday = (8 - new Date(now).getDay()) % 7 || 7;
  return [
    { label: new Date(soon).getDate() === new Date(now).getDate() ? "Later today" : "In 4 hours", until: soon },
    { label: "Tomorrow morning", until: morningIn(now, 1) },
    // On a Sunday that is tomorrow morning.
    ...(toMonday > 1 ? [{ label: "Next week", until: morningIn(now, toMonday) }] : []),
    { label: "When something changes", until: null },
  ];
}

export const putOff = (later: readonly Later[], { id, updatedAt, badges }: PrSummary, until: number | null): Later[] =>
  [{ id, until, updatedAt, badges: [...badges] }, ...later.filter((one) => one.id !== id)].slice(0, MAX_LATER);

function comesBack(one: Later, pr: PrSummary): boolean {
  if (URGENT.some((badge) => pr.badges.includes(badge) && !one.badges.includes(badge))) return true;
  if (one.until !== null) return false;
  return pr.updatedAt !== one.updatedAt || pr.badges.length !== one.badges.length || pr.badges.some((badge) => !one.badges.includes(badge));
}

/** Without what is over. The same list when nothing is, so that it need not be stored again. */
export function tidyLater(later: Later[], items: readonly PrSummary[], now: number): Later[] {
  const next = later.flatMap((one) => {
    if (one.until !== null && (one.until <= now || one.until > now + FURTHEST)) return [];
    // A pull request that is not there may only not be loaded yet.
    const pr = items.find(({ id }) => id === one.id);
    if (!pr) return [one];
    if (comesBack(one, pr)) return [];
    // Checks that passed meanwhile and fail again are news.
    const still = one.badges.filter((badge) => (pr.badges as string[]).includes(badge));
    return [still.length === one.badges.length ? one : { ...one, badges: still }];
  });
  return next.length === later.length && next.every((one, i) => one === later[i]) ? later : next;
}

/** Splits the plan into what to suggest and what is put off. */
export function splitPlan(plan: readonly PrSummary[], later: readonly Later[]): { wanted: PrSummary[]; off: PrSummary[] } {
  const isOff = (pr: PrSummary) => later.some((one) => one.id === pr.id && !comesBack(one, pr));
  return { wanted: plan.filter((pr) => !isOff(pr)), off: plan.filter(isOff) };
}

const isLater = (one: Partial<Later> | null): one is Later =>
  typeof one?.id === "string" && (one.until === null || Number.isFinite(one.until)) && typeof one.updatedAt === "string" && Array.isArray(one.badges) && one.badges.every((badge) => typeof badge === "string");

/** What was stored. Anything damaged is left out: then the pull request is only suggested again. */
export function readLater(stored: string | null): Later[] {
  try {
    const list: unknown = JSON.parse(stored ?? "");
    return Array.isArray(list) ? list.filter(isLater).slice(0, MAX_LATER) : [];
  } catch {
    return [];
  }
}
