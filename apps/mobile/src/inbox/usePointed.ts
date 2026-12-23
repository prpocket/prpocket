import { useRef, useState } from "react";

import type { Work } from "./auto";
import { isBare, openPointed, type Pointed, workOfIssue, workOfPull } from "./pointed";
import { knownNow } from "./remember";
import { prSource } from "./source";
import type { ProjectRef } from "./types";
import { readIssue, readPull } from "./useWork";

interface Look {
  pointed: Pointed;
  busy: boolean;
  error?: string;
  /** Which of these projects a ticket belongs to is for the user to say. */
  choose?: ProjectRef[];
}

/** Opens what a link in the user's words points to, so that they can go on with it here. */
export function usePointed(onFound: (work: Work, pointed: Pointed) => void) {
  const [known] = useState(knownNow);
  const [look, setLook] = useState<Look | null>(null);
  // An answer that comes after the user took the link away no longer counts.
  const turn = useRef(0);

  const open = async (pointed: Pointed, into?: ProjectRef) => {
    const mine = ++turn.current;
    const choose = into && look?.choose;
    setLook({ pointed, busy: true, choose });
    try {
      const opened = await openPointed(prSource, pointed, into);
      if (mine !== turn.current) return;
      if ("choose" in opened) {
        setLook({ pointed, busy: false, ...(isBare(pointed) ? { error: `None of your projects has a ticket ${pointed.key}. Paste the whole link to it.` } : { choose: opened.choose }) });
        return;
      }
      const work = opened.onIssue ? workOfIssue(await readIssue(known, opened.id)) : workOfPull(await readPull(known, opened.id));
      if (mine !== turn.current) return;
      if (work.ticket) known.ticketKeys.add(work.ticket);
      setLook(null);
      onFound(work, pointed);
    } catch (e) {
      if (mine !== turn.current) return;
      setLook({ pointed, busy: false, choose, error: e instanceof Error ? e.message : "Something went wrong." });
    }
  };
  const forget = () => {
    turn.current++;
    setLook(null);
  };
  return { ...look, open, forget };
}

export type PointedLook = ReturnType<typeof usePointed>;
