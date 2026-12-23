import * as Crypto from "expo-crypto";
import { useRef, useState } from "react";

import { ApiError } from "./http";
import type { Reference } from "./references";
import { knownNow } from "./remember";
import { prSource } from "./source";
import type { TeamStart, TeamView } from "../team/team";
import type { RunView, StartOptions } from "./types";

/** Starts Claude, and keeps what goes wrong for the page to show. Answers null then. */
export function useSend() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept for the same request, so a retry after a lost answer can't start Claude twice.
  const request = useRef({ text: "", key: "" });

  /** Which picture has arrived, and how many there are. */
  const [sending, setSending] = useState<{ at: number; of: number } | null>(null);
  /** The server's ids of those that are there, so a retry doesn't send them again. */
  const uploaded = useRef(new Map<string, string>());

  const upload = async (references: readonly Reference[]): Promise<string[]> => {
    const files = references.flatMap(({ key, kind, files }) => files.map((data, i) => ({ name: `${key} ${i}`, data, frame: kind === "video" })));
    const ids: string[] = [];
    for (const { name, data, frame } of files) {
      setSending({ at: ids.length + 1, of: files.length });
      const id = uploaded.current.get(name) ?? (await prSource.addReference(data, frame)).id;
      uploaded.current.set(name, id);
      ids.push(id);
    }
    return ids;
  };

  /** `what`: everything the request says, to know a retry by. */
  const deliver = async <Started>(what: unknown, references: readonly Reference[], start: (requestKey: string, pictures: { references?: string[] }) => Promise<Started>): Promise<Started | null> => {
    const same = JSON.stringify([what, references.map((r) => r.key)]);
    if (request.current.text !== same) request.current = { text: same, key: Crypto.randomUUID() };
    setBusy(true);
    setError(null);
    try {
      const ids = await upload(references);
      setSending(null);
      const started = await start(request.current.key, ids.length > 0 ? { references: ids } : {});
      // The same words sent again later are a new request.
      request.current = { text: "", key: "" };
      uploaded.current.clear();
      return started;
    } catch (e) {
      // The server may no longer have them. Its other refusals leave them there.
      if (e instanceof ApiError && e.code === "invalid_request") uploaded.current.clear();
      setError(e instanceof Error ? e.message : "Something went wrong.");
      return null;
    } finally {
      setSending(null);
      setBusy(false);
    }
  };
  const send = (id: string, instruction: string, options: StartOptions, references: readonly Reference[] = []): Promise<RunView | null> =>
    deliver([id, instruction, options], references, async (key, pictures) => {
      const known = knownNow();
      const run = await prSource.startRun(id, instruction, key, { ...options, ...pictures });
      known.started.set(run.id, run, Date.now());
      return run;
    });
  const sendTeam = (start: Omit<TeamStart, "requestKey" | "references">, references: readonly Reference[] = []): Promise<TeamView | null> =>
    deliver(start, references, (requestKey, pictures) => prSource.startTeam({ ...start, requestKey, ...pictures }));
  return { busy, error, sending, send, sendTeam, forgetError: () => setError(null) };
}
