import { useCallback, useEffect, useState } from "react";

import type { Work } from "./auto";
import { setGone } from "./gone";
import { ApiError } from "./http";
import type { Known } from "./known";
import { knownNow } from "./remember";
import { prSource } from "./source";
import type { IssueView, PrDetail } from "./types";

/** Reading a pull request costs requests to GitHub, so one that was read this recently will do. */
const RECENT_MS = 5 * 60_000;

/** A pull request as it is now, or as it was a few minutes ago when nothing says that it changed. */
export async function readPull(known: Known, id: string, updatedAt?: string): Promise<PrDetail> {
  const seen = known.prs.get(id);
  const asked = Date.now();
  if (seen && seen.at > known.wroteAt && asked - seen.at < RECENT_MS && (!updatedAt || Date.parse(seen.value.updatedAt) >= Date.parse(updatedAt))) return seen.value;
  const { value: detail, at } = await known.pulls.ask(id, known.wroteAt, () => prSource.get(id)).catch((e: unknown) => {
    // Merged or closed on GitHub since the list was read.
    if (e instanceof ApiError && e.code === "not_found") {
      known.lose(id);
      setGone(id, true);
    }
    throw e;
  });
  known.sawPull(detail, at);
  return detail;
}

export async function readIssue(known: Known, id: string): Promise<IssueView> {
  const seen = known.issues.get(id);
  const asked = Date.now();
  if (seen && seen.at > known.wroteAt && asked - seen.at < RECENT_MS) return seen.value;
  const issue = await prSource.getIssue(id);
  known.issues.set(id, issue, asked);
  return issue;
}

interface Read {
  id: string;
  pr?: PrDetail;
  issue?: IssueView;
  problem?: string;
}

/** The page behind what the user wants to ask about. `turn` reads it again. */
export function useWork(work: Work | null, turn: unknown) {
  const [known] = useState(knownNow);
  const [read, setRead] = useState<Read | null>(null);
  const [attempt, setAttempt] = useState(0);
  const id = work?.id;
  const isIssue = work?.kind === "issue";
  useEffect(() => {
    if (!id) return;
    let stopped = false;
    (isIssue ? readIssue(known, id).then((issue): Read => ({ id, issue })) : readPull(known, id).then((pr): Read => ({ id, pr }))).then(
      (next) => !stopped && setRead(next),
      (e) => !stopped && setRead({ id, problem: e instanceof Error ? e.message : "Something went wrong." }),
    );
    return () => {
      stopped = true;
    };
  }, [known, id, isIssue, turn, attempt]);
  const retry = useCallback(() => {
    setRead(null);
    setAttempt((n) => n + 1);
  }, []);
  // While another one loads, what was read last is about something else.
  return { ...(read?.id === id ? read : null), retry };
}
