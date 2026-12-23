import * as Crypto from "expo-crypto";
import { useRef, useState } from "react";

import { ApiError } from "./http";
import type { Reference } from "./references";
import { prSource } from "./source";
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

  const send = async (id: string, instruction: string, options: StartOptions, references: readonly Reference[] = []): Promise<RunView | null> => {
    const same = JSON.stringify([id, instruction, options, references.map((r) => r.key)]);
    if (request.current.text !== same) request.current = { text: same, key: Crypto.randomUUID() };
    setBusy(true);
    setError(null);
    try {
      const ids = await upload(references);
      setSending(null);
      const run = await prSource.startRun(id, instruction, request.current.key, { ...options, ...(ids.length > 0 ? { references: ids } : {}) });
      // The same words sent again later are a new request.
      request.current = { text: "", key: "" };
      uploaded.current.clear();
      return run;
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
  return { busy, error, sending, send, forgetError: () => setError(null) };
}
