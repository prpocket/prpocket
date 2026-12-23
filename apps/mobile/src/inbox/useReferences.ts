import { useState } from "react";

import { pickReferences, TAKES_VIDEO } from "./pickReferences";
import { blockedBy, type Reference, roomFor } from "./references";
import type { SetupReport } from "./types";

interface Context {
  /** Someone else's pull request can only be read. */
  readOnly?: boolean;
  /** Of the repository the run works in, when it is known. */
  setup?: SetupReport;
  /** What the run is about, for the way to a newer workflow. */
  workId?: string;
  onIssue?: boolean;
}

/** The pictures and the video that go along with what the user is writing. */
export function useReferences({ readOnly, setup, workId, onIssue }: Context) {
  const [items, setItems] = useState<Reference[]>([]);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const room = roomFor(items);

  const add = async () => {
    setAdding(true);
    setProblem(null);
    try {
      const picked = await pickReferences(items);
      if (!picked) return;
      setItems((now) => [...now, ...picked.added]);
      setProblem(picked.problem);
    } catch {
      setProblem("Your photos could not be opened.");
    } finally {
      setAdding(false);
    }
  };
  const blocked = blockedBy({ readOnly, setup });
  return {
    items,
    adding,
    problem,
    /** Why they can't go along here, or null. */
    blocked,
    /** Whether the message may be sent with what is there now. */
    ready: !adding && (items.length === 0 || blocked === null),
    canAdd: room.pictures > 0 || (room.video && TAKES_VIDEO),
    add: () => void add(),
    remove: (key: string) => {
      setItems(items.filter((i) => i.key !== key));
      setProblem(null);
    },
    clear: () => {
      setItems([]);
      setProblem(null);
    },
    setupPage: workId ? { pathname: "/setup/[id]" as const, params: { id: workId, ...(onIssue ? { issue: "1" } : {}) } } : null,
  };
}

export type References = ReturnType<typeof useReferences>;
