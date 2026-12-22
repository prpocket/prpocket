// Public values only. Never put a secret in the app: everything here ships to users.
export const SUPABASE_URL = "https://tgmrmvkmsewhfxnfzqwf.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_EEoZ-fto41XzyXx3v8Orng_Nj_7rZwF";

/** `/prs` is not deployed yet, so sample data is the default. Set EXPO_PUBLIC_DATA_SOURCE=api to use it. */
export const USE_SAMPLE_DATA = process.env.EXPO_PUBLIC_DATA_SOURCE !== "api";
