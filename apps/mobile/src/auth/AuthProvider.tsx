import type { Session } from "@supabase/supabase-js";
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useState } from "react";

import { forget, recall } from "../inbox/remember";
import { forgetPhone } from "../push/push";
import { signInWithGitHub } from "./signIn";
import { signOutHere, storedSession, supabase } from "./supabase";

interface Auth {
  /** undefined while the saved session is being read. */
  session: Session | null | undefined;
  signingIn: boolean;
  error: string | null;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}

async function signOut(): Promise<void> {
  // Needs the session, so it comes first.
  await forgetPhone();
  await signOutHere();
}

const AuthContext = createContext<Auth | null>(null);

// Sign-in state lives above the screens, so it survives the redirect back into the app.
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const enter = async (next: Session | null) => {
      if (next) await recall(next.user.id);
      else forget();
      setSession(next);
    };
    // The app opens with the saved session. supabase-js would first renew an expired one, which takes long on a bad connection.
    let last = storedSession().then(enter).catch(() => undefined);
    // One after another, so that a slow read from the phone never undoes a later change.
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      last = last.then(async () => {
        // Null at the start also means "could not be renewed right now". A session that is really over is no longer saved.
        const saved = !next && event === "INITIAL_SESSION" ? await storedSession().catch(() => null) : null;
        await enter(next ?? saved);
      });
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const signIn = useCallback(async () => {
    setSigningIn(true);
    setError(null);
    try {
      await signInWithGitHub();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed. Please try again.");
    } finally {
      setSigningIn(false);
    }
  }, []);

  const value = useMemo(() => ({ session, signingIn, error, signIn, signOut }), [session, signingIn, error, signIn]);
  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): Auth {
  const auth = use(AuthContext);
  if (!auth) throw new Error("useAuth needs AuthProvider");
  return auth;
}
