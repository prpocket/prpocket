import { useEffect, useState } from "react";

import { knownNow } from "./remember";
import { prSource } from "./source";

/**
 * Whether PRPocket's GitHub App is on this account's projects. Without it GitHub lets the app read there and
 * nothing else. Null until that is known. `ask`: a "no" from earlier is asked again, as it may be there by now.
 */
export function useInstalled(owner: string, ask = false): boolean | null {
  const [known] = useState(knownNow);
  const [on, setOn] = useState(known.me?.installations);
  const has = (list: readonly string[] | undefined) => list?.some((login) => login.toLowerCase() === owner.toLowerCase()) ?? null;
  const [stale] = useState(() => (ask ? has(known.me?.installations) !== true : known.me === undefined));
  useEffect(() => {
    if (!stale) return;
    let stopped = false;
    prSource.me().then(
      (me) => {
        known.sawMe(me);
        if (!stopped) setOn(me.installations);
      },
      () => undefined,
    );
    return () => {
      stopped = true;
    };
  }, [known, stale]);
  return has(on);
}
