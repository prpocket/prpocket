import { isAuthRetryableFetchError } from "@supabase/supabase-js";

import { supabase } from "../auth/supabase";
import { SUPABASE_URL, USE_SAMPLE_DATA } from "../config";
import { feelDone } from "../haptics";
import { ApiError, httpPrSource } from "./http";
import { changesNothing } from "./known";
import { noteWrite } from "./remember";
import { samplePrSource } from "./sample";
import type { PrSource } from "./types";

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

export const prSource: PrSource = USE_SAMPLE_DATA
  ? samplePrSource
  : httpPrSource({
      supabaseUrl: SUPABASE_URL,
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
