import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";

import { type Assigned, isRecent } from "./assigned";
import { ApiError } from "./http";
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
  return { found: seen?.value ?? null, error, loading, now, load };
}
