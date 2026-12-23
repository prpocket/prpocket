import * as Crypto from "expo-crypto";
import { useRef, useState } from "react";

import { prSource } from "./source";
import type { RunView, StartOptions } from "./types";

/** Starts Claude, and keeps what goes wrong for the page to show. Answers null then. */
export function useSend() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept for the same request, so a retry after a lost answer can't start Claude twice.
  const request = useRef({ text: "", key: "" });

  const send = async (id: string, instruction: string, options: StartOptions): Promise<RunView | null> => {
    const same = JSON.stringify([id, instruction, options]);
    if (request.current.text !== same) request.current = { text: same, key: Crypto.randomUUID() };
    setBusy(true);
    setError(null);
    try {
      const run = await prSource.startRun(id, instruction, request.current.key, options);
      // The same words sent again later are a new request.
      request.current = { text: "", key: "" };
      return run;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      return null;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, send, forgetError: () => setError(null) };
}
