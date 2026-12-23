import { useEffect, useState } from "react";

import { keep, knownNow } from "./remember";
import { prSource } from "./source";

/** The user's GitHub name, or null until (or unless) the backend says. Asked once, because the backend asks GitHub. */
export function useLogin(): string | null {
  const [known] = useState(knownNow);
  const [login, setLogin] = useState(known.saved.login ?? null);
  useEffect(() => {
    if (login) return;
    let stopped = false;
    prSource.me().then(
      (me) => {
        known.sawMe(me);
        keep(known, { login: me.login });
        if (!stopped) setLogin(me.login);
      },
      () => undefined,
    );
    return () => {
      stopped = true;
    };
  }, [known, login]);
  return login;
}
