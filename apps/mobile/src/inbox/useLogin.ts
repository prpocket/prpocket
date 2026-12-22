import { useEffect, useState } from "react";

import { useAuth } from "../auth/AuthProvider";
import { prSource } from "./source";

// Kept while the app is open, because the backend asks GitHub each time.
let known: { user: string; login: string } | null = null;

/** The user's GitHub name, or null until (or unless) the backend says. */
export function useLogin(): string | null {
  const user = useAuth().session?.user.id;
  const [found, setFound] = useState(known);
  useEffect(() => {
    if (!user || known?.user === user) return;
    let stopped = false;
    prSource.me().then(
      ({ login }) => {
        known = { user, login };
        if (!stopped) setFound(known);
      },
      () => undefined,
    );
    return () => {
      stopped = true;
    };
  }, [user]);
  return found && found.user === user ? found.login : null;
}
