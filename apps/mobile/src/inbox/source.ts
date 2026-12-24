import { isAuthRetryableFetchError } from "@supabase/supabase-js";

import { chosenAgent } from "../agent";
import { supabase } from "../auth/supabase";
import { SERVER_REGION, SUPABASE_URL } from "../config";
import { feelDone } from "../haptics";
import { createDemo } from "./demo";
import { inDemo, setDemo } from "./demo-mode";
import { ApiError, httpPrSource } from "./http";
import { changesNothing } from "./known";
import { knownNow, noteWrite } from "./remember";
import type { PrSource, RunView } from "./types";

const unreachable = () => new ApiError("network", 0, "Could not reach PRPocket. Check your connection.");

/** Offline, supabase-js tries for half a minute to renew an expired session. Nothing has been sent by then, so giving up early is safe. */
const RENEW_LIMIT_MS = 10_000;

async function currentSession() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(unreachable()), RENEW_LIMIT_MS);
  });
  try {
    return await Promise.race([supabase.auth.getSession(), limit]);
  } finally {
    clearTimeout(timer);
  }
}

const real = httpPrSource({
      supabaseUrl: SUPABASE_URL,
      region: SERVER_REGION,
      agent: chosenAgent,
      // While developing: where the time goes, in the window that Expo runs in.
      ...(__DEV__ ? { onAnswer: (line: string) => console.log(line) } : {}),
      onWrite: noteWrite,
      onWritten: (path) => {
        if (!changesNothing(path)) feelDone();
      },
      getToken: async () => {
        const { data, error } = await currentSession();
        // The session expired and could not be renewed offline. That is no reason to sign the user out.
        if (error && isAuthRetryableFetchError(error)) throw unreachable();
        return data.session?.access_token ?? null;
      },
    });

let demo: PrSource | null = null;

/** From now on every screen gets the demo's data, from its start. */
export function enterDemo(): void {
  demo = createDemo({ agent: chosenAgent, onWrite: () => noteWrite("demo") });
  setDemo(true);
}

export function leaveDemo(): void {
  setDemo(false);
  demo = null;
}

const RUN_CALLS: ReadonlySet<PropertyKey> = new Set<keyof PrSource>(["startRun", "getRun", "confirmRun", "discardRun", "keepRun"]);

/** Whoever asks about a run, every other page then knows how it stands. */
const noted = (call: (...args: unknown[]) => Promise<RunView>, name: PropertyKey) => async (...args: unknown[]): Promise<RunView> => {
  const [known, asked] = [knownNow(), Date.now()];
  const run = await call(...args);
  known.sawRun(run, name === "getRun" ? asked : Date.now());
  return run;
};

/** Where every screen gets its data: the backend, or the demo. */
export const prSource: PrSource = new Proxy(real, {
  get: (target, name) => {
    const found: unknown = Reflect.get(inDemo() && demo ? demo : target, name);
    return RUN_CALLS.has(name) ? noted(found as Parameters<typeof noted>[0], name) : found;
  },
});
