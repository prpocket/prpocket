import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { setGone, useGone } from "./gone";
import { ApiError } from "./http";
import { isFresh } from "./known";
import { withRuns } from "./lately";
import { isStale, mergePage, ofRole, sortInbox } from "./logic";
import { keep, knownNow } from "./remember";
import type { SavedList } from "./saved";
import type { PrSource, PrSummary, Role } from "./types";
import { loadFoundNews } from "./useNews";

interface List {
  /** null until the first load succeeds, unless a copy was kept on the phone. */
  items: PrSummary[] | null;
  nextCursor?: string;
  syncedAt?: string;
  /** When it was asked for. 0 for the copy on the phone. */
  asked: number;
  error: string | null;
}

const startWith = (saved: SavedList | undefined): List => ({ items: null, asked: 0, error: null, ...saved });

/** Both lists. The one that is opened first is loaded first; asking GitHub again covers both. */
export function useInbox(source: PrSource, onSignedOut: () => void) {
  const [known] = useState(knownNow);
  const [lists, setLists] = useState<Record<Role, List>>(() => ({ author: startWith(known.saved.author), reviewer: startWith(known.saved.reviewer) }));
  /** The user pulled the list down. */
  const [refreshing, setRefreshing] = useState(false);
  /** Updates under way, pulled or in the background. */
  const [syncs, setSyncs] = useState(0);
  const [syncFailed, setSyncFailed] = useState(false);
  /** For "3 h ago" labels. */
  const [now, setNow] = useState(() => Date.now());

  const opened = useRef(new Set<Role>());
  /** The first loads are still under way. */
  const starting = useRef(false);
  // Only the newest load of a list may change it. Goes up when a load starts, and when it succeeds.
  const latest = useRef<Record<Role, number>>({ author: 0, reviewer: 0 });
  const loaded = useRef<Record<Role, number>>({ author: 0, reviewer: 0 });
  /** When the list on screen was asked for. */
  const askedAt = useRef<Partial<Record<Role, number>>>({});
  /** The value of `latest` that a next page is being fetched for. */
  const loadingMore = useRef<Partial<Record<Role, number>>>({});

  const update = useCallback((role: Role, change: Partial<List>) => setLists((all) => ({ ...all, [role]: { ...all[role], ...change } })), []);

  const fail = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.code === "unauthenticated") onSignedOut();
      return error instanceof Error ? error.message : "Something went wrong.";
    },
    [onSignedOut],
  );

  /** Reads what the backend has stored. Answers when that was last synced. */
  const load = useCallback(
    async (role: Role): Promise<string | undefined> => {
      const turn = ++latest.current[role];
      const asked = Date.now();
      try {
        let page = await source.list(undefined, role);
        let items = ofRole(page.items, role);
        // As much as was on screen, so the list doesn't shrink under the user.
        while (page.nextCursor && items.length < loaded.current[role]) {
          page = await source.list(page.nextCursor, role);
          items = mergePage(items, ofRole(page.items, role));
        }
        if (turn !== latest.current[role]) return undefined;
        latest.current[role]++;
        loaded.current[role] = items.length;
        askedAt.current[role] = asked;
        const list = { items: sortInbox(items), syncedAt: page.syncedAt };
        update(role, { ...list, nextCursor: page.nextCursor, asked, error: null });
        for (const pr of items) {
          known.glimpses.set(pr.id, pr, asked);
          // It was opened again somewhere else.
          if (asked > known.wroteAt) setGone(pr.id, false);
        }
        keep(known, { [role]: list });
        return page.syncedAt;
      } catch (e) {
        const error = fail(e);
        if (turn === latest.current[role]) update(role, { error });
        return undefined;
      }
    },
    [source, known, fail, update],
  );

  /** Asks GitHub, then reloads the open lists. A failure still shows what the backend has. */
  const sync = useCallback(async (): Promise<string | null> => {
    setSyncs((n) => n + 1);
    let error: string | null = null;
    await source.refresh().catch((e) => (error = fail(e)));
    await Promise.all([loadFoundNews(known), ...[...opened.current].map(load)]);
    setSyncFailed(error !== null);
    setSyncs((n) => n - 1);
    return error;
  }, [source, known, fail, load]);

  /** Shows what is stored at once, and asks GitHub in the background when that is old. */
  const show = useCallback(
    async (roles: Role[]) => {
      setSyncs((n) => n + 1);
      const synced: (string | undefined)[] = [];
      // One by one: at the very first start each would make the server read GitHub, and it does that once a minute.
      for (const role of roles) synced.push(await load(role));
      if (synced.some((at) => at !== undefined && isStale(at, Date.now()))) await sync();
      setSyncs((n) => n - 1);
    },
    [load, sync],
  );

  const open = useCallback(
    (role: Role) => {
      if (opened.current.size > 0) {
        // Reading a pull request may have brought its row up to date.
        if (!starting.current && !isFresh(askedAt.current[role], Math.max(known.wroteAt, known.readAt), Date.now())) void load(role);
        return;
      }
      const both: Role[] = role === "author" ? ["author", "reviewer"] : ["reviewer", "author"];
      both.forEach((each) => opened.current.add(each));
      starting.current = true;
      void show(both).finally(() => (starting.current = false));
    },
    [known, load, show],
  );

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    const subscription = AppState.addEventListener("change", (next) => {
      if (next !== "active") return;
      setNow(Date.now());
      void show([...opened.current]);
    });
    return () => {
      clearInterval(tick);
      subscription.remove();
    };
  }, [show]);

  const loadMore = useCallback(
    async (role: Role) => {
      const { nextCursor, items } = lists[role];
      const turn = latest.current[role];
      if (!nextCursor || loadingMore.current[role] === turn) return;
      loadingMore.current[role] = turn;
      try {
        const page = await source.list(nextCursor, role);
        if (turn !== latest.current[role]) return;
        const merged = mergePage(items ?? [], ofRole(page.items, role));
        loaded.current[role] = merged.length;
        update(role, { items: sortInbox(merged), nextCursor: page.nextCursor });
      } catch (e) {
        update(role, { error: fail(e) });
      } finally {
        if (loadingMore.current[role] === turn) delete loadingMore.current[role];
      }
    },
    [source, lists, fail, update],
  );

  const refresh = async (role: Role) => {
    setRefreshing(true);
    const error = await sync();
    if (error) update(role, { error });
    setRefreshing(false);
  };
  const retry = (role: Role) => {
    update(role, { error: null });
    void show([role]);
  };

  // One that was closed leaves at once, and one that an AI works on says how far that is, not when the list has been read again.
  const gone = useGone();
  const getRuns = () => known.runs;
  const runs = useSyncExternalStore(known.watchRuns, getRuns, getRuns);
  const shown = useMemo(() => {
    const now = (list: List): List => ({ ...list, items: list.items && withRuns(list.items.filter((pr) => !gone.has(pr.id)), runs, list.asked) });
    return { author: now(lists.author), reviewer: now(lists.reviewer) };
  }, [lists, gone, runs]);

  return { lists: shown, refreshing, syncing: syncs > 0, syncFailed, now, open, refresh, retry, loadMore };
}

export const InboxContext = createContext<ReturnType<typeof useInbox> | null>(null);

export function useSharedInbox() {
  const inbox = use(InboxContext);
  if (!inbox) throw new Error("useSharedInbox needs InboxContext");
  return inbox;
}
