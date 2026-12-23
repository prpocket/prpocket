// The user's inbox as this phone knows it. What the user marks shows at once, and is taken back when the server refuses.
import { InOrder } from "./soon.ts";
import type { NewsItem, NewsMark, NewsPage, PrSource } from "./types.ts";

export type NewsFilter = "all" | "unread";
type Source = Pick<PrSource, "listNews" | "markNews">;

interface List {
  items: NewsItem[];
  next?: string;
}

/** What the server said, by filter. A list that wasn't read yet is missing. */
export interface NewsLists {
  all?: List;
  unread?: List;
  /** How many are unread, also those that aren't loaded. */
  count: number;
}

export interface NewsState extends NewsLists {
  loading: boolean;
  /** Why the last try to load failed. */
  problem: string | null;
}

const isAbout = (item: NewsItem, mark: NewsMark): boolean =>
  "ids" in mark ? mark.ids.includes(item.id)
  : "runId" in mark ? item.runId === mark.runId
  : "teamId" in mark ? item.teamId === mark.teamId
  : "prId" in mark ? item.prId === mark.prId && !item.runId
  : Date.parse(item.at) <= Date.parse(mark.until);

/** The lists once a mark has arrived. Doing it twice changes nothing more. */
export function marked(lists: NewsLists, mark: NewsMark): NewsLists {
  const known = new Map([...(lists.unread?.items ?? []), ...(lists.all?.items ?? [])].map((item) => [item.id, item]));
  let { count } = lists;
  for (const item of known.values()) {
    if (isAbout(item, mark) && item.read !== (mark.as !== "unread")) count += item.read ? 1 : -1;
  }
  // Everything newer than that is on the first page, so what is left of it is all there is.
  if ("until" in mark && mark.as !== "unread") count = [...known.values()].filter((item) => !item.read && !isAbout(item, mark)).length;
  const change = (list: List | undefined): List | undefined =>
    list && {
      ...list,
      items: mark.as === "done" ? list.items.filter((item) => !isAbout(item, mark)) : list.items.map((item) => (isAbout(item, mark) ? { ...item, read: mark.as === "read" } : item)),
    };
  return { all: change(lists.all), unread: change(lists.unread), count: Math.max(0, count) };
}

/** Newest first, as the server sorts. */
const isAfter = (a: NewsItem, b: NewsItem): boolean => Date.parse(a.at) < Date.parse(b.at) || (Date.parse(a.at) === Date.parse(b.at) && a.id < b.id);

/** A new first page, with the older pages that were already loaded still under it. */
export function withFirstPage(old: List | undefined, page: NewsPage): List {
  const last = page.items.at(-1);
  // Without a shared row there could be something in between that nobody loaded.
  const joins = page.next !== undefined && last !== undefined && old?.items.some((item) => page.items.some((p) => p.id === item.id));
  const older = joins ? old!.items.filter((item) => isAfter(item, last)) : [];
  return older.length > 0 ? { items: [...page.items, ...older], next: old!.next } : { items: page.items, next: page.next };
}

/** What to show under a filter. Null while nothing is known. */
export function shownNews(state: NewsState, filter: NewsFilter): { items: NewsItem[] | null; more: boolean } {
  if (filter === "all") return { items: state.all?.items ?? null, more: state.all?.next !== undefined };
  const items = (state.unread ?? state.all)?.items.filter((item) => !item.read) ?? null;
  // Until its own list is here, an empty one could be wrong.
  if (!state.unread && state.count > 0 && !items?.length) return { items: null, more: false };
  return { items, more: state.count > 0 && state.unread?.next !== undefined };
}

export class News {
  private base: NewsLists;
  /** On their way to the server. */
  private going: NewsMark[] = [];
  private readonly order = new InOrder();
  /** Goes up with everything that makes an answer under way outdated. */
  private version = 0;
  private readonly asked = new Map<NewsFilter, { version: number; answer: Promise<NewsPage> }>();
  private loads = 0;
  private problem: string | null = null;
  private readonly listeners = new Set<() => void>();
  private shown: NewsState;

  constructor(saved?: { items: NewsItem[]; count: number }) {
    this.base = saved ? { all: { items: saved.items }, count: saved.count } : { count: 0 };
    this.shown = { ...this.base, loading: false, problem: null };
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  readonly state = (): NewsState => this.shown;

  private tell(): void {
    this.shown = { ...this.going.reduce(marked, this.base), loading: this.loads > 0, problem: this.problem };
    for (const listener of this.listeners) listener();
  }

  /** The server may have found something since anything was asked. */
  expectMore(): void {
    this.version++;
  }

  private ask(source: Source, filter: NewsFilter): Promise<NewsPage> {
    const under = this.asked.get(filter);
    if (under?.version === this.version) return under.answer;
    const mine = { version: this.version, answer: source.listNews({ unread: filter === "unread" }) };
    this.asked.set(filter, mine);
    const over = () => void (this.asked.get(filter) === mine && this.asked.delete(filter));
    mine.answer.then(over, over);
    return mine.answer;
  }

  /** Reads the newest page. Everyone who wants it at the same time gets the same answer. */
  async load(source: Source, filter: NewsFilter): Promise<void> {
    this.loads++;
    this.tell();
    try {
      let version: number;
      let page: NewsPage;
      do {
        version = this.version;
        page = await this.ask(source, filter);
        // A mark that arrived meanwhile may not be in it.
      } while (version !== this.version);
      this.base = { ...this.base, [filter]: withFirstPage(this.base[filter], page), count: page.unread };
      this.problem = null;
    } catch (e) {
      this.problem = e instanceof Error ? e.message : "Something went wrong.";
    }
    this.loads--;
    this.tell();
  }

  async loadMore(source: Source, filter: NewsFilter): Promise<void> {
    const before = this.base[filter]?.next;
    if (before === undefined || this.loads > 0) return;
    this.loads++;
    this.tell();
    try {
      const version = this.version;
      const page = await source.listNews({ before, unread: filter === "unread" });
      const now = this.base[filter];
      if (version === this.version && now?.next === before) {
        const known = new Set(now.items.map((item) => item.id));
        this.base = { ...this.base, [filter]: { items: [...now.items, ...page.items.filter((item) => !known.has(item.id))], next: page.next }, count: page.unread };
      }
      this.problem = null;
    } catch (e) {
      this.problem = e instanceof Error ? e.message : "Something went wrong.";
    }
    this.loads--;
    this.tell();
  }

  /** Answers why the server refused, once it did, or null. By then it is shown as it was. */
  mark(source: Source, mark: NewsMark): Promise<unknown> {
    this.going = [...this.going, mark];
    this.tell();
    return new Promise((resolve) => {
      let refused: unknown = null;
      const settle = () => {
        this.going = this.going.filter((one) => one !== mark);
        if (refused === null) this.base = marked(this.base, mark);
        this.version++;
        this.tell();
        resolve(refused);
      };
      // One after the other, so that the last tap is what stays.
      this.order.add(async () => {
        await source.markNews(mark);
        settle();
      }, (error) => {
        refused = error ?? new Error("Something went wrong.");
        settle();
      });
    });
  }

  /** What to keep for the next start. Undefined when nothing was read yet. */
  toKeep(): { items: NewsItem[]; count: number } | undefined {
    return this.base.all && { items: this.base.all.items, count: this.base.count };
  }
}
