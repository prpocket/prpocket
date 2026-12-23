// Public values only. Never put a secret in the app: everything here ships to users.
export const SUPABASE_URL = "https://tgmrmvkmsewhfxnfzqwf.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_EEoZ-fto41XzyXx3v8Orng_Nj_7rZwF";

/** Set EXPO_PUBLIC_DATA_SOURCE=sample to open the demo at once, without signing in or a backend. */
export const START_IN_DEMO = process.env.EXPO_PUBLIC_DATA_SOURCE === "sample";
