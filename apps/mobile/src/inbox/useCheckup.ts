import { useCallback, useEffect, useState } from "react";

import { prSource } from "./source";
import type { CheckupItem, PrDetail } from "./types";

export interface Checkup {
  items: CheckupItem[] | null;
  failed: boolean;
  retry: () => void;
}

/** Loaded after the page and again when the PR changes. A failure never reaches the rest of the page. */
export function useCheckup(pr: PrDetail | undefined): Checkup {
  const [items, setItems] = useState<CheckupItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const { id, headSha, updatedAt } = pr ?? {};
  useEffect(() => {
    if (!id) return;
    let stopped = false;
    prSource.getCheckup(id).then(
      (next) => {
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
  }, [id, headSha, updatedAt, attempt]);
  const retry = useCallback(() => {
    setItems(null);
    setFailed(false);
    setAttempt((n) => n + 1);
  }, []);
  return { items, failed, retry };
}
