// The short welcome after the first sign-in: whether this user has seen it.
import { router } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect } from "react";

const keyOf = (userId: string) => `prpocket-welcome-${userId}`;

export const noteWelcomed = (userId: string): Promise<void> => SecureStore.setItemAsync(keyOf(userId), "1").catch(() => undefined);

/** When the account is deleted. */
export const forgetWelcome = (userId: string): Promise<void> => SecureStore.deleteItemAsync(keyOf(userId)).catch(() => undefined);

/** Opens it once for each user of this phone. When the phone can't say, it stays closed. */
export function useWelcome(userId: string | undefined): void {
  useEffect(() => {
    if (!userId) return;
    let stopped = false;
    SecureStore.getItemAsync(keyOf(userId)).then(
      (seen) => {
        if (seen === null && !stopped) router.push("/welcome");
      },
      () => undefined,
    );
    return () => {
      stopped = true;
    };
  }, [userId]);
}
