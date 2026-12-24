import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { useGone } from "./gone";
import { isWorking, takeTurns } from "./history";
import { ApiError } from "./http";
import { movedOn } from "./lately";
import { needsUser, type TeamLine, withoutTeams } from "../team/team";
import { knownNow } from "./remember";
import type { HistoryFilter, PrSource, RunHistory, RunLine, RunView } from "./types";
import { loadFoundNews } from "./useNews";

/** Each look costs a few GitHub requests per run, so the list is slower than a run's own page. */
const POLL_MS = 10_000;
/** In the other tabs, which only show that Claude is working. */
const SLOW_POLL_MS = 20_000;

interface Loaded extends RunHistory {
  filter: HistoryFilter | null;
  /** When it was asked for. */
  asked: number;
}

/** Everything Claude did, and what is waiting. It lives above the tabs, so that the tab can count what waits. */
export function useActivity(source: PrSource, onSignedOut: () => void) {
  const gone = useGone();
  const [known] = useState(knownNow);
  const getRuns = () => known.runs;
  const runs = useSyncExternalStore(known.watchRuns, getRuns, getRuns);
  const [read, setHistory] = useState<Loaded | null>(null);
  const history = useMemo(() => read && movedOn(read, runs, read.asked), [read, runs]);
  const [allTeams, setTeams] = useState<TeamLine[]>([]);
  const [filter, setFilter] = useState<HistoryFilter | null>(null);
  /** What GitHub said last about the runs that are working. */
  const [live, setLive] = useState<Record<string, RunView>>({});
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [open, setOpen] = useState(false);
  const [near, setNear] = useState(false);
  /** For "3 h ago" labels. */
  const [now, setNow] = useState(() => Date.now());

  const held = useRef<Loaded | null>(null);
  const wanted = useRef<HistoryFilter | null>(null);
  // Only the newest load may change the list.
  const latest = useRef(0);
  const startedAt = useRef(0);
  const turns = useRef(0);

  const put = useCallback((next: Loaded) => {
    held.current = next;
    setHistory(next);
  }, []);
  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.code === "unauthenticated") onSignedOut();
      // A backend from before the history answers that there is no such address.
      if (e instanceof ApiError && e.code === "not_found") return setError("PRPocket's server doesn't keep this list yet. Your runs are still on their pull requests.");
      setError(e instanceof Error ? e.message : "Something went wrong.");
    },
    [onSignedOut],
  );

  const load = useCallback(async () => {
    const turn = ++latest.current;
    const asked = (startedAt.current = Date.now());
    const filter = wanted.current;
    const shown = held.current?.filter === filter ? held.current.items.length : 0;
    try {
      // The runs are worth showing without the teams.
      const [first, found] = await Promise.all([source.listRuns({ ...(filter ? { filter } : {}) }), source.listTeams().catch(() => null)]);
      let { items, next } = first;
      // As much as was on screen, so the list doesn't shrink under the user.
      while (next && items.length < shown && turn === latest.current) {
        const page = await source.listRuns({ before: next, ...(filter ? { filter } : {}) });
        items = [...items, ...page.items];
        next = page.next;
      }
      if (turn !== latest.current) return;
      put({ ...first, items, next, filter, asked });
      if (found) setTeams(found);
      setNow(Date.now());
      setError(null);
    } catch (e) {
      if (turn === latest.current) fail(e);
    }
  }, [source, put, fail]);

  /** On the way into the tabs, or into this one. Both happen at once when a run's page closes. */
  const visit = useCallback(() => {
    if (Date.now() - startedAt.current > 1_000) void load();
  }, [load]);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60_000);
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") void load();
    });
    return () => {
      clearInterval(tick);
      subscription.remove();
    };
  }, [load]);

  // Runs may have ended while nobody looked. Outside the tabs one look per load is enough, to count what waits.
  const working = read?.working;
  /** Asking for a team also moves it on, so its runs need no look of their own. */
  const teamIds = allTeams.filter((team) => team.state === "working").map((team) => team.id).join(" ");
  const runIds = withoutTeams(working ?? [], allTeams).map((run) => run.id).join(" ");
  useEffect(() => {
    // Looks again after every load, also when it found the same ones.
    if (!working || (!runIds && !teamIds)) return;
    const [ids, teams] = [runIds, teamIds].map((all) => all.split(" ").filter(Boolean));
    let asking = false;
    let stopped = false;
    const look = async () => {
      if (asking || AppState.currentState !== "active") return;
      asking = true;
      // One that can't be read now is asked about again on its next turn.
      const turn = turns.current++;
      const [answers, moved] = await Promise.all([
        Promise.all(takeTurns(ids, turn).map((id) => source.getRun(id).catch(() => null))),
        Promise.all(takeTurns(teams, turn).map((id) => source.getTeam(id).catch(() => null))),
      ]);
      asking = false;
      if (stopped) return;
      const seen = answers.filter((r) => r !== null);
      setLive((all) => ({ ...all, ...Object.fromEntries(seen.map((r) => [r.id, r])) }));
      const went = moved.filter((team) => team !== null);
      setTeams((all) => all.map((team) => went.find((one) => one.id === team.id) ?? team));
      if (!seen.some((r) => !isWorking(r.state)) && !went.some((team) => team.state !== "working")) return;
      void load();
      void loadFoundNews(knownNow());
    };
    void look();
    const timer = open || near ? setInterval(() => void look(), open ? POLL_MS : SLOW_POLL_MS) : undefined;
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [working, runIds, teamIds, open, near, source, load]);

  /** While the tab is on screen. Answers how to say that it no longer is. */
  const show = useCallback(() => {
    setOpen(true);
    visit();
    return () => setOpen(false);
  }, [visit]);

  /** The same for all tabs together. */
  const watch = useCallback(() => {
    setNear(true);
    visit();
    return () => setNear(false);
  }, [visit]);

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };
  const choose = (next: HistoryFilter | null) => {
    wanted.current = next;
    setFilter(next);
    void load();
  };
  const loadMore = async () => {
    const from = held.current;
    if (!from?.next || from.filter !== filter || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await source.listRuns({ before: from.next, ...(filter ? { filter } : {}) });
      const at = held.current;
      // The list may have been loaded again in the meantime, or for another filter.
      if (at && at.filter === from.filter && at.next === from.next) put({ ...at, items: [...at.items, ...page.items], next: page.next });
    } catch (e) {
      fail(e);
    }
    setLoadingMore(false);
  };

  /** Not deleted, neither by itself nor with its team. */
  const kept = (run: RunLine) => !gone.has(run.id) && !(run.team && gone.has(run.team));
  const waiting = (history?.waiting ?? []).filter(kept);
  const teams = allTeams.filter((team) => !gone.has(team.id));
  return {
    waiting, teams,
    /** How many things wait for the user. A team is one, whatever number of runs it took. */
    count: withoutTeams(waiting, teams).length + teams.filter((team) => needsUser(team, waiting)).length,
    working: (history?.working ?? []).map((line): RunLine & Pick<RunView, "stages"> => (live[line.id] ? { ...line, stages: live[line.id].stages } : line)),
    week: history?.week,
    /** null while they are loaded, for the first time or for another filter. */
    items: history?.filter === filter ? history.items.filter(kept) : null,
    more: history?.filter === filter && history.next !== undefined,
    loaded: history !== null,
    filter, error, refreshing, loadingMore, now, watch, show, load, refresh, choose, loadMore,
  };
}

export const ActivityContext = createContext<ReturnType<typeof useActivity> | null>(null);

export function useSharedActivity() {
  const activity = use(ActivityContext);
  if (!activity) throw new Error("useSharedActivity needs ActivityContext");
  return activity;
}
