import { createClient, type Session } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import { AppState } from "react-native";

import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "../config";
import { sessionExpired, sessionIn } from "./flow";

/** The name supabase-js uses by default. */
const SESSION_KEY = `sb-${new URL(SUPABASE_URL).hostname.split(".")[0]}-auth-token`;

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    // The session stays in the iOS Keychain / Android Keystore.
    storage: {
      getItem: (key) => SecureStore.getItemAsync(key),
      setItem: (key, value) => SecureStore.setItemAsync(key, value),
      removeItem: (key) => SecureStore.deleteItemAsync(key),
    },
    storageKey: SESSION_KEY,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

// Refresh the session only while the app is in the foreground.
AppState.addEventListener("change", (state) => {
  if (state === "active") supabase.auth.startAutoRefresh();
  else supabase.auth.stopAutoRefresh();
});

/** What is saved on the phone, without asking the server or waiting for a renewal. */
export const storedSession = async (): Promise<Session | null> => sessionIn(await SecureStore.getItemAsync(SESSION_KEY));

/** Signs out this phone only, with or without a connection. */
export async function signOutHere(): Promise<void> {
  // supabase-js would first try to renew an expired session, for half a minute when offline.
  if (sessionExpired(await SecureStore.getItemAsync(SESSION_KEY), Date.now())) await SecureStore.deleteItemAsync(SESSION_KEY);
  await supabase.auth.signOut({ scope: "local" });
}
