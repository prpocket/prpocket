// What the app has seen since it was opened, so a page can show at once and be brought up to
// date behind it. In memory only. A new one is made for each user, so nothing passes between them.
import type { Assigned } from "./assigned.ts";
import { addRun, type SeenRuns } from "./lately.ts";
import { isActive } from "./logic.ts";
import type { ManageView } from "./manage.ts";
import { News } from "./news.ts";
import type { Saved } from "./saved.ts";
import type { MergedLately } from "../profile/merged.ts";
import type { Profile } from "../profile/profile.ts";
import type { LinkedTicket } from "./tickets.ts";
import type { Badge, Board, CheckupItem, Choices, IssueView, Me, PrDetail, ProjectRef, RunView, SimilarIssue } from "./types.ts";

/** Something read from the server. `at` is when it was asked for, in milliseconds. */
export interface Seen<T> {
  value: T;
  at: number;
}

/** The last few of a kind. */
export class Recent<T> {
  private readonly entries = new Map<string, Seen<T>>();
  private readonly most: number;
  constructor(most = 20) {
    this.most = most;
  }
  get(id: string): Seen<T> | undefined {
    return this.entries.get(id);
  }
  set(id: string, value: T, at: number): void {
    // Last in the list again, so the one that goes is the one read longest ago.
    this.entries.delete(id);
    this.entries.set(id, { value, at });
    if (this.entries.size > this.most) this.entries.delete(this.entries.keys().next().value!);
  }
  delete(id: string): void {
    this.entries.delete(id);
  }
}

/** Requests under way, so that parts of the app that want the same thing at the same time ask once. */
export class Asking<T> {
  private readonly waiting = new Map<string, { at: number; answer: Promise<Seen<T>> }>();

  /** Joins a request that was sent after `changedAt`, or sends one. */
  ask(id: string, changedAt: number, read: () => Promise<T>, now = Date.now()): Promise<Seen<T>> {
    const under = this.waiting.get(id);
    if (under && under.at > changedAt) return under.answer;
    const mine = {
      at: now,
      answer: read()
        .then((value) => ({ value, at: now }))
        .finally(() => {
          if (this.waiting.get(id) === mine) this.waiting.delete(id);
        }),
    };
    this.waiting.set(id, mine);
    return mine.answer;
  }
}

/** What a list says about a page, to show while the page loads. */
export interface Glimpse extends ProjectRef {
  number: number;
  title: string;
  author?: string;
  badges?: Badge[];
}

export class Known {
  /** Missing while nobody is signed in: then nothing is kept on the phone. */
  readonly user?: string;
  saved: Saved;
  readonly prs = new Recent<PrDetail>();
  readonly pulls = new Asking<PrDetail>();
  readonly issues = new Recent<IssueView>();
  /** What the user may do to an issue or pull request, by `manageKey`. */
  readonly managed = new Recent<ManageView>();
  readonly manages = new Asking<ManageView>();
  /** Issues that look like another one, by its id. Asked for once. */
  readonly similar = new Recent<SimilarIssue[]>();
  readonly checkups = new Recent<CheckupItem[]>();
  /** The tickets a pull request is about, by its id, and the version of it that was read. */
  readonly tickets = new Recent<{ list: LinkedTicket[]; version: string }>();
  /** Keys of tickets, one for each Jira project that was seen. */
  readonly ticketKeys = new Set<string>();
  /** By `boardKey`. */
  readonly boards = new Recent<Board>();
  /** Other people's, by login in lower case. */
  readonly profiles = new Recent<Profile>();
  readonly glimpses = new Recent<Glimpse>(300);
  /** Runs this app has just started, so that their page doesn't open empty. */
  readonly started = new Recent<RunView>(5);
  /** How every run stood that this app saw, whichever page asked. */
  runs: SeenRuns = new Map();
  private readonly watchers = new Set<() => void>();
  /** The user's inbox. */
  readonly news: News;
  /** The real id of a page that was opened by `pendingId`. */
  readonly ids = new Map<string, string>();
  /** The user's account, once it was read. */
  me?: Me;
  /** What the user wants to hear about, once it was read. */
  choices?: Choices;
  /** What is assigned to the user, once it was read. */
  assigned?: Seen<Assigned>;
  /** The user's pull requests that were merged lately, once they were read. Null from an older backend. */
  merged?: Seen<MergedLately | null>;
  /** When this app last changed something. */
  wroteAt = 0;
  /** When a page was last read. That also brings the server's lists up to date. */
  readAt = 0;

  constructor(user?: string, saved: Saved = {}) {
    this.user = user;
    this.saved = saved;
    this.news = new News(saved.news);
    for (const pr of [...(saved.author?.items ?? []), ...(saved.reviewer?.items ?? [])]) this.glimpses.set(pr.id, pr, 0);
    for (const issue of saved.projects?.issues ?? []) this.glimpses.set(issue.id, issue, 0);
  }

  sawPull(pr: PrDetail, at: number): void {
    this.prs.set(pr.id, pr, at);
    this.readAt = Date.now();
  }

  /** A run that started or moved on, also as the last one of its pull request or issue. That page would show the old one until it is read again. */
  sawRun(run: RunView, at = Date.now()): void {
    // An answer from before it was pushed or discarded.
    if ((this.runs.get(run.id)?.at ?? 0) > at) return;
    if (run.prId) {
      withLast(this.prs, run.prId, run);
      withLast(this.issues, run.prId, run);
    }
    const runs = addRun(this.runs, run, at);
    if (runs === this.runs) return;
    this.runs = runs;
    for (const tell of this.watchers) tell();
  }

  /** Told when a run is in another state. */
  readonly watchRuns = (tell: () => void): (() => void) => {
    this.watchers.add(tell);
    return () => void this.watchers.delete(tell);
  };

  sawChoices(choices: Choices | undefined): void {
    this.choices = choices;
  }

  sawAssigned(value: Assigned, at: number): void {
    this.assigned = { value, at };
  }

  sawMerged(value: MergedLately | null, at: number): void {
    this.merged = { value, at };
  }

  sawMe(me: Me): void {
    this.me = me;
  }

  /** The server's id for a page that was opened by a pending one. */
  found(pending: string, id: string): void {
    this.ids.set(pending, id);
    const glimpse = this.glimpses.get(pending);
    if (glimpse) this.glimpses.set(id, glimpse.value, glimpse.at);
  }

  /** For a page the server no longer has. */
  lose(id: string): void {
    this.readAt = Date.now();
    this.prs.delete(id);
    this.tickets.delete(id);
    this.issues.delete(id);
    for (const [pending, real] of this.ids) if (real === id) this.ids.delete(pending);
  }
}

function withLast<T extends { latestRun?: RunView; latestQuestion?: RunView }>(pages: Recent<T>, id: string, run: RunView): void {
  const seen = pages.get(id);
  if (!seen) return;
  const which = run.mode === "ask" || seen.value.latestQuestion?.id === run.id ? "latestQuestion" : "latestRun";
  const last = seen.value[which];
  // One that ended may have given way to the change before it.
  if (last?.id !== run.id && !(isActive(run.state) && (!last || Date.parse(run.createdAt) > Date.parse(last.createdAt)))) return;
  pages.set(id, { ...seen.value, [which]: run }, seen.at);
}

export const boardKey = ({ owner, repo }: ProjectRef): string => `${owner}/${repo}`.toLowerCase();

/** Names an issue or pull request in every list, whether or not it has an id there. */
export const itemKey = (project: ProjectRef, number: number): string => `${boardKey(project)}#${number}`;

/** Projects to offer: where the user has open pull requests, then what the server suggests. None that is there already. */
export function toOffer(pulls: readonly ProjectRef[], suggested: readonly ProjectRef[], added: readonly ProjectRef[]): { project: ProjectRef; contributes: boolean }[] {
  const seen = new Set(added.map(boardKey));
  const take = (from: readonly ProjectRef[], contributes: boolean) =>
    from.flatMap(({ owner, repo }) => {
      const key = boardKey({ owner, repo });
      if (seen.has(key)) return [];
      seen.add(key);
      return [{ project: { owner, repo }, contributes }];
    });
  return [...take(pulls, true).slice(0, 5), ...take(suggested, false)];
}

const FRESH_MS = 20_000;

/** Whether what was read at `at` can be shown without asking again. `changedAt`: when it may last have changed. */
export const isFresh = (at: number | undefined, changedAt: number, now: number): boolean => at !== undefined && at > changedAt && now - at < FRESH_MS && now >= at;

/** Requests that only open a page or ask GitHub for news change nothing that is on screen. */
export const changesNothing = (path: string): boolean => /^\/prs\/refresh$|^\/references$|^\/me\/|^\/projects\/[^/]+\/[^/]+\/((pulls|issues)\/\d+|tickets\/[^/]+)$/.test(path);

/** Stands in for the id of a project's pull request or issue until the server gives it one. */
export const pendingId = ({ owner, repo }: ProjectRef, number: number): string => `${owner}~${repo}~${number}`;

export function parsePending(id: string): (ProjectRef & { number: number }) | null {
  const [, owner, repo, number] = /^([a-z\d-]+)~([\w.-]+)~(\d{1,9})$/i.exec(id) ?? [];
  return number ? { owner, repo, number: Number(number) } : null;
}
