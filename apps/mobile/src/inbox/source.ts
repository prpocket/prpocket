import { isAuthRetryableFetchError } from "@supabase/supabase-js";

import { supabase } from "../auth/supabase";
import { SUPABASE_URL, USE_SAMPLE_DATA } from "../config";
import { ApiError, httpPrSource } from "./http";
import { samplePrSource } from "./sample";
import type { PrSource } from "./types";

export const prSource: PrSource = USE_SAMPLE_DATA
  ? samplePrSource
  : httpPrSource({
      supabaseUrl: SUPABASE_URL,
      getToken: async () => {
        const { data, error } = await supabase.auth.getSession();
        // The session expired and could not be renewed offline. That is no reason to sign the user out.
        if (error && isAuthRetryableFetchError(error)) throw new ApiError("network", 0, "Could not reach PRPocket. Check your connection.");
        return data.session?.access_token ?? null;
      },
    });
