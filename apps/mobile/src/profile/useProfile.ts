import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";

import { useAuth } from "../auth/AuthProvider";
import { ApiError } from "../inbox/http";
import type { Seen } from "../inbox/known";
import { keep, knownNow } from "../inbox/remember";
import { prSource } from "../inbox/source";
import type { Profile } from "./profile";

/** A profile changes slowly, and reading one is a lot of work for GitHub. */
const FRESH_MS = 5 * 60_000;

/** Someone's profile, or the user's own without a `login`. Shows what is known at once, and reads it again behind that. */
export function useProfile(login?: string) {
  const { signOut } = useAuth();
  const [known] = useState(knownNow);
  const key = login?.toLowerCase();
  const [seen, setSeen] = useState<Seen<Profile> | undefined>(() => (key === undefined ? known.saved.profile : known.profiles.get(key)));
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  // Only the newest load may change the page.
  const turn = useRef(0);
  const readAt = useRef(seen?.at);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    const at = Date.now();
    setLoading(true);
    try {
      const value = await prSource.getProfile(login);
      if (key === undefined) keep(known, { profile: { value, at }, login: value.login });
      else known.profiles.set(key, value, at);
      if (mine !== turn.current) return;
      readAt.current = at;
      setSeen({ value, at });
      setError(null);
    } catch (e) {
      if (mine !== turn.current) return;
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      setError(e instanceof Error ? e.message : "Something went wrong.");
    }
    setNow(Date.now());
    setLoading(false);
  }, [known, key, login, signOut]);
  useFocusEffect(
    useCallback(() => {
      const age = readAt.current === undefined ? Infinity : Date.now() - readAt.current;
      if (age < 0 || age > FRESH_MS) void load();
    }, [load]),
  );
  return { profile: seen?.value ?? null, at: seen?.at, error, loading, now, load };
}
