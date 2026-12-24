import { useEffect, useState } from "react";

import { isActive } from "./logic";
import { knownNow } from "./remember";
import { prSource } from "./source";
import type { RunView } from "./types";

const POLL_MS = 4_000;

/** Follows a run until there is something to review or it ends. A missed check is retried by the next one. */
export function useRun(run: RunView | null, onChange: (run: RunView) => void) {
  const id = run?.id;
  const waiting = run !== null && isActive(run.state) && run.state !== "staged";
  useEffect(() => {
    if (!id || !waiting) return;
    let stopped = false;
    const known = knownNow();
    const check = () =>
      prSource.getRun(id).then(
        (next) => {
          if (stopped) return;
          known.sawRun(next);
          onChange(next);
        },
        () => undefined,
      );
    void check();
    const timer = setInterval(check, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [id, waiting, onChange]);
}

/** "1:05" since a run started. */
export function useElapsed(since: string | undefined, running: boolean): string {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [running]);
  const seconds = since ? Math.max(0, Math.floor((now - Date.parse(since)) / 1000)) : 0;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
