// The user's pull requests that were merged lately, as docs/API.md has them, and the week they can share.
import type { ProjectRef } from "../inbox/types.ts";
import { many } from "./profile.ts";

export interface MergedPull extends ProjectRef {
  number: number;
  title: string;
  url: string;
  mergedAt: string;
}

export interface MergedLately {
  /** Newest first. */
  pulls: MergedPull[];
  /** Can be more than those in the list. */
  total: number;
}

/** Null when it is something else: an older backend answers this as it does GET /me. */
export function readMerged(answer: unknown): MergedLately | null {
  const { pulls, total } = (answer ?? {}) as Partial<MergedLately>;
  return Array.isArray(pulls) && typeof total === "number" ? { pulls, total } : null;
}

const WEEK_MS = 7 * 24 * 60 * 60_000;
/** Longer than this, nobody reads it. */
const MAX_LINKS = 20;

/** The last 7 days as text to share. Null when nothing was merged in them. */
export function weekText({ pulls, total }: MergedLately, now: number): string | null {
  const week = pulls.filter(({ mergedAt }) => now - Date.parse(mergedAt) <= WEEK_MS);
  if (week.length === 0) return null;
  const projects = new Map<string, MergedPull[]>();
  for (const pull of week.slice(0, MAX_LINKS)) {
    const name = `${pull.owner}/${pull.repo}`;
    projects.set(name, [...(projects.get(name) ?? []), pull]);
  }
  // The list can end before the week does.
  const atLeast = week.length === pulls.length && total > pulls.length ? "at least " : "";
  return [
    `My last 7 days on GitHub: ${atLeast}${many(week.length, "pull request")} merged.`,
    ...[...projects].map(([name, own]) => [name, ...own.map(({ number, title, url }) => `#${number} ${title}\n${url}`)].join("\n")),
    ...(week.length > MAX_LINKS ? [`And ${week.length - MAX_LINKS} more.`] : []),
  ].join("\n\n");
}
