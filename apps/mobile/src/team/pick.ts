// Whether one AI or a team starts, and who does what in it. Kept on this phone, like the choice of the AI in agent.tsx.
import * as SecureStore from "expo-secure-store";
import { useLayoutEffect, useSyncExternalStore } from "react";

import { NO_PICK, readPick, type TeamPick } from "./team";

const keyOf = (userId: string) => `prpocket-team-${userId}`;

let pick: TeamPick = NO_PICK;
let owner: string | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const listen = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
const current = (): TeamPick => pick;

export function pickTeam(change: Partial<TeamPick>): void {
  pick = { ...pick, ...change };
  tell();
  // If the phone can't store it, it still counts until the app is closed.
  if (owner) SecureStore.setItemAsync(keyOf(owner), JSON.stringify(pick)).catch(() => undefined);
}

/** When the account is deleted. */
export const forgetTeamPick = (userId: string): Promise<void> => SecureStore.deleteItemAsync(keyOf(userId)).catch(() => undefined);

/** Brings back what this user of the phone chose. */
export function useStoredTeamPick(userId: string | undefined): void {
  useLayoutEffect(() => {
    owner = userId ?? null;
    pick = NO_PICK;
    if (userId) {
      try {
        pick = readPick(SecureStore.getItem(keyOf(userId)));
      } catch {
        // Nothing can be read, so it starts as for a new user.
      }
    }
    tell();
  }, [userId]);
}

export const useTeamPick = (): TeamPick => useSyncExternalStore(listen, current, current);
