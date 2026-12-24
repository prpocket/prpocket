// What the user put off with "Not now". Kept on this phone, like the mode in mode.ts.
import * as SecureStore from "expo-secure-store";
import { useLayoutEffect, useSyncExternalStore } from "react";

import { inDemo } from "./demo-mode";
import { type Later, putOff, readLater, tidyLater } from "./later";
import type { PrSummary } from "./types";

const keyOf = (userId: string) => `prpocket-later-${userId}`;

let later: Later[] = [];
let owner: string | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const listen = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const current = (): Later[] => later;

function save(next: Later[]): void {
  if (next === later) return;
  later = next;
  tell();
  // If the phone can't store it, it still counts until the app is closed.
  if (owner) SecureStore.setItemAsync(keyOf(owner), JSON.stringify(next)).catch(() => undefined);
}

export const notNow = (pr: PrSummary, until: number | null): void => save(putOff(later, pr, until));
export const bringBack = (): void => save([]);
/** Ends what is over, by the clock or by what the list says now. */
export const tidy = (items: readonly PrSummary[], now: number): void => save(tidyLater(later, items, now));

/** When the account is deleted. */
export const forgetLater = (userId: string): Promise<void> => SecureStore.deleteItemAsync(keyOf(userId)).catch(() => undefined);

/** Brings back what this user of the phone put off, before the card suggests anything. */
export function useStoredLater(userId: string | undefined): void {
  useLayoutEffect(() => {
    // The demo starts afresh each time and stores nothing.
    owner = userId && !inDemo() ? userId : null;
    later = [];
    if (owner) {
      try {
        later = tidyLater(readLater(SecureStore.getItem(keyOf(owner))), [], Date.now());
      } catch {
        // Nothing can be read, so nothing is put off.
      }
    }
    tell();
  }, [userId]);
}

export const useLater = (): Later[] => useSyncExternalStore(listen, current, current);
