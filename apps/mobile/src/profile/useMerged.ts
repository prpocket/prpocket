import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";

import { isRecent } from "../inbox/assigned";
import { knownNow } from "../inbox/remember";
import { prSource } from "../inbox/source";

/** The user's pull requests that were merged lately. Asks nobody while `on` is false. */
export function useMerged(on: boolean) {
  const [known] = useState(knownNow);
  const [seen, setSeen] = useState(known.merged);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Only the newest answer counts.
  const turn = useRef(0);

  const load = useCallback(async () => {
    if (!on) return;
    const mine = ++turn.current;
    const at = Date.now();
    try {
      const value = await prSource.listMerged();
      if (mine !== turn.current) return;
      known.sawMerged(value, at);
      setSeen({ value, at });
      setFailed(false);
    } catch {
      if (mine !== turn.current) return;
      setFailed(true);
    }
    setNow(Date.now());
  }, [known, on]);

  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      const last = known.merged;
      if (!last || !isRecent(last.at, known.wroteAt, Date.now())) void load();
    }, [known, load]),
  );
  return { merged: seen?.value ?? null, failed: failed && !seen, now, load };
}
