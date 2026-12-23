// Whether the user is contributing or maintaining now. Kept on this phone, like the choice of the AI in agent.tsx.
import * as SecureStore from "expo-secure-store";
import { useLayoutEffect, useSyncExternalStore } from "react";

import { type Mode, readMode } from "./modes";

const keyOf = (userId: string) => `prpocket-mode-${userId}`;

let chosen: Mode | null = null;
let owner: string | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const listen = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const current = (): Mode => chosen ?? "contributing";

export function chooseMode(mode: Mode): void {
  chosen = mode;
  tell();
  // If the phone can't store it, it still counts until the app is closed.
  if (owner) SecureStore.setItemAsync(keyOf(owner), mode).catch(() => undefined);
}

/** For somebody who never chose. It is stored too, so the app decides this only once. */
export function startIn(mode: Mode): void {
  if (chosen === null) chooseMode(mode);
}

/** When the account is deleted. */
export const forgetMode = (userId: string): Promise<void> => SecureStore.deleteItemAsync(keyOf(userId)).catch(() => undefined);

/** Brings back what this user of the phone chose, before the tabs are drawn. */
export function useStoredMode(userId: string | undefined): void {
  useLayoutEffect(() => {
    owner = userId ?? null;
    chosen = null;
    if (userId) {
      try {
        chosen = readMode(SecureStore.getItem(keyOf(userId)));
      } catch {
        // Nothing can be read, so it starts as for a new user.
      }
    }
    tell();
  }, [userId]);
}

export const useMode = (): Mode => useSyncExternalStore(listen, current, current);
