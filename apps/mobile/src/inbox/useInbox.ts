import { createContext, use, useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { ApiError } from "./http";
import { isStale, mergePage, ofRole, sortInbox } from "./logic";
import type { PrSource, PrSummary, Role } from "./types";

interface List {
  /** null until the first load succeeds. */
  items: PrSummary[] | null;
  nextCursor?: string;
  syncedAt?: string;
  error: string | null;
}

const EMPTY: List = { items: null, error: null };

/** Both lists. Each is loaded when its tab is first opened; asking GitHub again covers both. */
export function useInbox(source: PrSource, onSignedOut: () => void) {
  const [lists, setLists] = useState<Record<Role, List>>({ author: EMPTY, reviewer: EMPTY });
  /** The user pulled the list down. */
  const [refreshing, setRefreshing] = useState(false);
  /** Requests to GitHub under way, pulled or in the background. */
  const [syncs, setSyncs] = useState(0);
  const [syncFailed, setSyncFailed] = useState(false);
  /** For "3 h ago" labels. */
  const [now, setNow] = useState(() => Date.now());

  const opened = useRef(new Set<Role>());
  // Only the newest load of a list may change it. Goes up when a load starts, and when it succeeds.
  const latest = useRef<Record<Role, number>>({ author: 0, reviewer: 0 });
  const loaded = useRef<Record<Role, number>>({ author: 0, reviewer: 0 });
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
        update(role, { items: sortInbox(items), nextCursor: page.nextCursor, syncedAt: page.syncedAt, error: null });
        return page.syncedAt;
      } catch (e) {
        const error = fail(e);
        if (turn === latest.current[role]) update(role, { error });
        return undefined;
      }
    },
    [source, fail, update],
  );

  /** Asks GitHub, then reloads the open lists. A failure still shows what the backend has. */
  const sync = useCallback(async (): Promise<string | null> => {
    setSyncs((n) => n + 1);
    let error: string | null = null;
    await source.refresh().catch((e) => (error = fail(e)));
    await Promise.all([...opened.current].map(load));
    setSyncFailed(error !== null);
    setSyncs((n) => n - 1);
    return error;
  }, [source, fail, load]);

  /** Shows what is stored at once, and asks GitHub in the background when that is old. */
  const show = useCallback(
    async (roles: Role[]) => {
      const synced = await Promise.all(roles.map(load));
      if (synced.some((at) => at !== undefined && isStale(at, Date.now()))) await sync();
    },
    [load, sync],
  );

  const open = useCallback(
    (role: Role) => {
      if (opened.current.has(role)) return void load(role);
      opened.current.add(role);
      void show([role]);
    },
    [load, show],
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

  return { lists, refreshing, syncing: syncs > 0, syncFailed, now, open, refresh, retry, loadMore };
}

export const InboxContext = createContext<ReturnType<typeof useInbox> | null>(null);

export function useSharedInbox() {
  const inbox = use(InboxContext);
  if (!inbox) throw new Error("useSharedInbox needs InboxContext");
  return inbox;
}
