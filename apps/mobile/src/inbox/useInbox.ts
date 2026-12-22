import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { ApiError } from "./http";
import { mergePage, sortInbox } from "./logic";
import type { PrSource, PrSummary } from "./types";

interface State {
  /** null until the first load succeeds. */
  items: PrSummary[] | null;
  nextCursor?: string;
  syncedAt?: string;
  /** When the list was loaded, for "3 h ago" labels. */
  now: number;
  error: string | null;
  refreshing: boolean;
}

export function useInbox(source: PrSource, onSignedOut: () => void) {
  const [state, setState] = useState<State>({ items: null, now: 0, error: null, refreshing: false });
  // Only the newest load may change the screen.
  const latest = useRef(0);
  const loadingMore = useRef(false);

  const fail = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.code === "unauthenticated") onSignedOut();
      return error instanceof Error ? error.message : "Something went wrong.";
    },
    [onSignedOut],
  );

  const load = useCallback(
    async (askGitHub: boolean) => {
      const turn = ++latest.current;
      let error: string | null = null;
      // A failed refresh still shows what the backend already has.
      if (askGitHub) await source.refresh().catch((e) => (error = fail(e)));
      try {
        const page = await source.list();
        if (turn !== latest.current) return;
        setState({ items: sortInbox(page.items), nextCursor: page.nextCursor, syncedAt: page.syncedAt, now: Date.now(), error, refreshing: false });
      } catch (e) {
        const message = fail(e);
        if (turn === latest.current) setState((s) => ({ ...s, error: message, refreshing: false }));
      }
    },
    [source, fail],
  );

  const loadMore = useCallback(async () => {
    const cursor = state.nextCursor;
    if (!cursor || loadingMore.current) return;
    loadingMore.current = true;
    const turn = latest.current;
    try {
      const page = await source.list(cursor);
      if (turn === latest.current) {
        setState((s) => ({ ...s, items: sortInbox(mergePage(s.items ?? [], page.items)), nextCursor: page.nextCursor }));
      }
    } catch (e) {
      const message = fail(e);
      setState((s) => ({ ...s, error: message }));
    } finally {
      loadingMore.current = false;
    }
  }, [source, state.nextCursor, fail]);

  useEffect(() => {
    // load() only sets state once the source has answered.
    queueMicrotask(() => void load(false));
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") load(false);
    });
    return () => subscription.remove();
  }, [load]);

  // Called from the screen: clear the old error, then load.
  const refresh = () => {
    setState((s) => ({ ...s, error: null, refreshing: true }));
    void load(true);
  };
  const retry = () => {
    setState((s) => ({ ...s, error: null }));
    void load(false);
  };

  return { ...state, refresh, retry, loadMore };
}
