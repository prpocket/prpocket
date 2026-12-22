import { supabase } from "../auth/supabase";
import { SUPABASE_URL, USE_SAMPLE_DATA } from "../config";
import { httpPrSource } from "./http";
import { samplePrSource } from "./sample";
import type { PrSource } from "./types";

export const prSource: PrSource = USE_SAMPLE_DATA
  ? samplePrSource
  : httpPrSource({
      supabaseUrl: SUPABASE_URL,
      getToken: async () => (await supabase.auth.getSession()).data.session?.access_token ?? null,
    });
