import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError } from "./http";
import { knownNow } from "./remember";
import { prSource } from "./source";
import { addTickets, type TicketPage } from "./tickets";
import type { ProjectRef } from "./types";

export interface Tickets {
  /** Null until read. */
  page: TicketPage | null;
  /** The project's tickets are in a Jira, whether or not it answers now. */
  hasJira: boolean;
  error: string | null;
  busy: "filter" | "more" | null;
  /** Only those nobody has. */
  free: boolean;
  setFree: (free: boolean) => void;
  more: () => void;
  reload: () => Promise<void>;
}

/** A project's Jira tickets, loaded next to the rest of its screen and never in its way. */
export function useTickets({ owner, repo }: ProjectRef): Tickets {
  const [page, setPage] = useState<TicketPage | null>(null);
  const [failure, setFailure] = useState<{ code: string; message: string } | null>(null);
  const [busy, setBusy] = useState<Tickets["busy"]>(null);
  const [free, setOnlyFree] = useState(false);
  // Only the newest request may change what is shown.
  const turn = useRef(0);

  const read = useCallback(
    async (onlyFree: boolean, shown?: TicketPage) => {
      const mine = ++turn.current;
      try {
        const next = await prSource.listTickets({ owner, repo }, { free: onlyFree, ...(shown?.next ? { after: shown.next } : {}) });
        if (next.jira) knownNow().ticketKeys.add(`${next.jira.project}-1`);
        if (mine !== turn.current) return;
        setPage(shown ? addTickets(shown, next) : next);
        setFailure(null);
      } catch (e) {
        if (mine === turn.current) setFailure(e instanceof ApiError ? { code: e.code, message: e.message } : { code: "unknown", message: "Something went wrong." });
      }
      if (mine === turn.current) setBusy(null);
    },
    [owner, repo],
  );
  useEffect(() => {
    void Promise.resolve().then(() => read(false));
  }, [read]);

  return {
    page,
    hasJira: Boolean(page?.jira) || failure?.code === "jira_error",
    // An older backend knows no tickets, and other trouble before the first answer is the whole screen's to tell.
    error: page?.jira || failure?.code === "jira_error" ? (failure?.message ?? null) : null,
    busy,
    free,
    setFree(next) {
      setOnlyFree(next);
      setPage((now) => now && { ...now, tickets: [], next: undefined });
      setBusy("filter");
      void read(next);
    },
    more() {
      if (!page?.next) return;
      setBusy("more");
      void read(free, page);
    },
    reload: () => read(free),
  };
}
