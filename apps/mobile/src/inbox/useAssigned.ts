import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";

import { type Assigned, isRecent } from "./assigned";
import { setGone, useGone } from "./gone";
import { ApiError } from "./http";
import { itemKey } from "./known";
import { knownNow } from "./remember";
import { prSource } from "./source";

const NOTHING: Assigned = { items: [], more: false, jiras: [], problems: [] };

export interface AssignedLook {
  /** Null until it was read once. */
  found: Assigned | null;
  /** Why nothing at all could be read. */
  error: string | null;
  loading: boolean;
  now: number;
  load: () => Promise<void>;
}

/** What is assigned to the user. Asks nobody while `on` is false. */
export function useAssigned(on = true): AssignedLook {
  const [known] = useState(knownNow);
  const [seen, setSeen] = useState(known.assigned);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Only the newest answer counts.
  const turn = useRef(0);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    const at = Date.now();
    setLoading(true);
    try {
      const value = (await prSource.listAssigned()) ?? NOTHING;
      if (mine !== turn.current) return;
      known.sawAssigned(value, at);
      setSeen({ value, at });
      // It was opened again somewhere else.
      if (at > known.wroteAt) for (const item of value.items) if (item.ticket === undefined) setGone(itemKey(item, item.number), false);
      setError(null);
    } catch (e) {
      if (mine !== turn.current) return;
      // Offline, everything around it says so already.
      if (!(e instanceof ApiError && e.code === "network")) setError(e instanceof Error ? e.message : "Something went wrong.");
    }
    setNow(Date.now());
    setLoading(false);
  }, [known]);

  useFocusEffect(
    useCallback(() => {
      if (!on) return;
      // Another part of the app may have read it since.
      const last = known.assigned;
      setSeen(last);
      setNow(Date.now());
      if (!last || last.value.problems.length > 0 || !isRecent(last.at, known.wroteAt, Date.now())) void load();
    }, [on, known, load]),
  );
  // What was closed on its own page leaves at once. A ticket's number is Jira's.
  const gone = useGone();
  const found = useMemo(() => seen && { ...seen.value, items: seen.value.items.filter((item) => item.ticket !== undefined || !gone.has(itemKey(item, item.number))) }, [seen, gone]);
  return { found: found ?? null, error, loading, now, load };
}
