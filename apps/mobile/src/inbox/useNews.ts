import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import type { Known } from "./known";
import type { NewsFilter } from "./news";
import { keep, knownNow } from "./remember";
import { prSource } from "./source";
import type { NewsMark } from "./types";

const keepNews = (known: Known) => keep(known, { news: known.news.toKeep() });

/** Without a filter, everything the user has looked at so far. */
export async function loadNews(known: Known, filter?: NewsFilter): Promise<void> {
  const filters: NewsFilter[] = filter ? [filter] : known.news.state().unread ? ["all", "unread"] : ["all"];
  await Promise.all(filters.map((each) => known.news.load(prSource, each)));
  keepNews(known);
}

export const loadMoreNews = (known: Known, filter: NewsFilter): Promise<void> => known.news.loadMore(prSource, filter);

/** After GitHub was asked or a run ended: what was found by then is not in an earlier answer. */
export function loadFoundNews(known: Known): Promise<void> {
  known.news.expectMore();
  return loadNews(known);
}

/** Shows at once. Answers why the server refused, or null. */
export async function markNews(known: Known, mark: NewsMark): Promise<unknown> {
  const refused = await known.news.mark(prSource, mark);
  keepNews(known);
  return refused;
}

export function useNews() {
  const [known] = useState(knownNow);
  const state = useSyncExternalStore(known.news.subscribe, known.news.state, known.news.state);
  return { known, state };
}

/** How many news items are unread, for the tab. Also keeps them up to date, so use it once, above the tabs. */
export function useUnread(): number {
  const { known, state } = useNews();
  // At the start, and on the way back from a page that may have found or read some.
  useFocusEffect(useCallback(() => void loadNews(known), [known]));
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") void loadNews(known);
    });
    return () => subscription.remove();
  }, [known]);
  return state.count;
}

/** A page that shows something has told its news. Again whenever `at` changes, and not while there is no id. */
export function useSeenNews(kind: "prId" | "runId" | "teamId", id: string | undefined, at?: number): void {
  const [known] = useState(knownNow);
  useEffect(() => {
    // It stays unread when the server can't be reached.
    if (id) void markNews(known, kind === "prId" ? { prId: id, as: "read" } : kind === "teamId" ? { teamId: id, as: "read" } : { runId: id, as: "read" });
  }, [known, kind, id, at]);
}
