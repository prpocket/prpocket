import { useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError } from "../inbox/http";
import { prSource } from "../inbox/source";
import type { RunView } from "../inbox/types";
import { type TeamLine, teamOn, type TeamView } from "./team";

const POLL_MS = 4_000;
/** On the page of its pull request, which only says that it is there. */
const SLOW_POLL_MS = 10_000;

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** One team, followed while it works. Asking for it also moves it on. */
export function useTeam(id: string, onSignedOut: () => void) {
  const [team, setTeam] = useState<TeamView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** Only the newest answer counts, so one from before a tap never hides what it did. */
  const turn = useRef(0);

  const take = useCallback(
    async (ask: () => Promise<TeamView>): Promise<boolean> => {
      const mine = ++turn.current;
      try {
        const next = await ask();
        if (mine !== turn.current) return true;
        setTeam(next);
        setError(null);
        return true;
      } catch (e) {
        if (mine !== turn.current) return false;
        if (e instanceof ApiError && e.code === "unauthenticated") onSignedOut();
        setError(messageOf(e));
        return false;
      }
    },
    [onSignedOut],
  );
  const load = useCallback(() => take(() => prSource.getTeam(id)), [take, id]);
  // Also on the way back from the change, which may have been pushed there.
  useFocusEffect(useCallback(() => void load(), [load]));

  const working = team?.state === "working" && busy === null;
  useEffect(() => {
    if (!working) return;
    let asking = false;
    const timer = setInterval(async () => {
      if (asking) return;
      asking = true;
      await load();
      asking = false;
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [working, load]);

  /** Something the user decided. Answers whether it worked. */
  const act = async (name: string, ask: () => Promise<TeamView>): Promise<boolean> => {
    setBusy(name);
    const worked = await take(ask);
    setBusy(null);
    return worked;
  };
  return { team, error, busy, load, act };
}

/** The team to show on the page of a pull request or issue. `onMoved` is told when it got further. */
export function useTeamOn(workId: string, run: Pick<RunView, "team" | "state"> | null | undefined, onMoved: () => void): TeamLine | undefined {
  const [teams, setTeams] = useState<TeamLine[]>([]);
  useFocusEffect(
    useCallback(() => {
      let current = true;
      // The page is worth showing without it.
      prSource.listTeams().then((found) => current && setTeams(found.filter((team) => team.prId === workId)), () => undefined);
      return () => {
        current = false;
      };
    }, [workId]),
  );
  const team = teamOn(teams, workId, run);
  const following = team?.state === "working" ? team.id : undefined;
  useEffect(() => {
    if (!following) return;
    let stopped = false;
    const timer = setInterval(
      () =>
        prSource.getTeam(following).then(
          (next) => {
            if (stopped) return;
            setTeams((all) => all.map((one) => (one.id === next.id ? next : one)));
            if (next.state !== "working") onMoved();
          },
          () => undefined,
        ),
      SLOW_POLL_MS,
    );
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [following, onMoved]);
  return team;
}
