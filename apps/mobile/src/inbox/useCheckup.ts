import { useCallback, useEffect, useState } from "react";

import { isFresh } from "./known";
import { knownNow } from "./remember";
import { prSource } from "./source";
import type { CheckupItem, PrDetail } from "./types";

export interface Checkup {
  items: CheckupItem[] | null;
  failed: boolean;
  retry: () => void;
}

/** Loaded next to the page and again when the PR changes. A failure never reaches the rest of the page. `id` is null until it is known. */
export function useCheckup(id: string | null, pr: PrDetail | undefined): Checkup {
  const [known] = useState(knownNow);
  const [items, setItems] = useState<CheckupItem[] | null>(() => (id && known.checkups.get(id)?.value) || null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const version = pr && `${pr.headSha} ${pr.updatedAt}`;
  const [checked, setChecked] = useState(version);
  if (version !== checked) {
    setChecked(version);
    // The first time only says what is being checked already.
    if (checked) setAttempt((n) => n + 1);
  }
  useEffect(() => {
    if (!id || (attempt === 0 && isFresh(known.checkups.get(id)?.at, known.wroteAt, Date.now()))) return;
    let stopped = false;
    const asked = Date.now();
    prSource.getCheckup(id).then(
      (next) => {
        known.checkups.set(id, next.items, asked);
        if (stopped) return;
        setItems(next.items);
        setFailed(false);
      },
      () => {
        if (!stopped) setFailed(true);
      },
    );
    return () => {
      stopped = true;
    };
  }, [known, id, attempt]);
  const retry = useCallback(() => {
    setItems(null);
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);
  return { items, failed, retry };
}
