import Constants, { ExecutionEnvironment } from "expo-constants";
import { router } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect } from "react";
import { Platform } from "react-native";

import { inDemo } from "../inbox/demo-mode";
import { prSource } from "../inbox/source";
import { pathOf } from "./logic";

/** This phone's address at Expo, kept only while notifications are on. */
const KEY = "prpocket-push-token";

// Expo Go on Android has no notifications from a server. Loading the package there would only show an error.
const supported = Platform.OS === "ios" || (Platform.OS === "android" && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient);
const load = () => import("expo-notifications");
const projectId = (): string | undefined => Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;

/** Why this phone can't have notifications, or null when it can. */
export const pushProblem = (): string | null =>
  inDemo() ? "The demo has no notifications. Sign in to turn them on."
  : !supported ? "Notifications don't work in Expo Go on this phone. They need the installed app."
  : !projectId() ? "This copy of PRPocket isn't set up for notifications yet."
  : null;

export const pushIsOn = async (): Promise<boolean> => supported && (await SecureStore.getItemAsync(KEY)) !== null;

/** The same at once, for the first picture of a screen. */
export function pushIsOnNow(): boolean {
  try {
    return supported && SecureStore.getItem(KEY) !== null;
  } catch {
    return false;
  }
}

async function register(): Promise<"sent" | "failed" | "not_needed"> {
  const { data } = await (await load()).getExpoPushTokenAsync({ projectId: projectId() });
  const { welcome } = await prSource.addPhone(data);
  await SecureStore.setItemAsync(KEY, data);
  return welcome;
}

/** Asks for permission when needed. "denied" can only be changed in the phone's settings. */
export async function turnPushOn(): Promise<"on" | "denied" | "failed"> {
  const problem = pushProblem();
  if (problem) throw new Error(problem);
  const notifications = await load();
  if (Platform.OS === "android") {
    await notifications.setNotificationChannelAsync("default", { name: "Pull requests", importance: notifications.AndroidImportance.DEFAULT });
  }
  const before = await notifications.getPermissionsAsync();
  const allowed = before.granted || (await notifications.requestPermissionsAsync()).granted;
  if (!allowed) return "denied";
  return (await register()) === "failed" ? "failed" : "on";
}

export async function turnPushOff(): Promise<void> {
  const token = await SecureStore.getItemAsync(KEY);
  if (token) await prSource.removePhone(token);
  await SecureStore.deleteItemAsync(KEY);
}

/** Before signing out. Must not hold it up, with or without a connection. */
export async function forgetPhone(): Promise<void> {
  if (!(await pushIsOn().catch(() => false))) return;
  const wait = new Promise((resolve) => setTimeout(resolve, 4_000));
  await Promise.race([turnPushOff().catch(() => undefined), wait]);
  await SecureStore.deleteItemAsync(KEY).catch(() => undefined);
  // Also stops them when the server could not be told.
  await load().then((n) => n.unregisterForNotificationsAsync()).catch(() => undefined);
}

/** Opens the right page when a notification is tapped, and keeps this phone's address up to date. */
export function usePush(signedIn: boolean): void {
  useEffect(() => {
    if (!supported || !signedIn) return;
    let stop: (() => void) | undefined;
    let stopped = false;
    void (async () => {
      const notifications = await load();
      if (stopped) return;
      notifications.setNotificationHandler({
        handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
      });
      const open = (data: unknown) => {
        const path = pathOf(data);
        // A tab is already there, under whatever is open.
        if (path === "/inbox") router.dismissTo(path);
        else if (path) router.push(path);
      };
      // The tap that started the app came before anyone was listening.
      const first = notifications.getLastNotificationResponse();
      if (first) {
        notifications.clearLastNotificationResponse();
        open(first.notification.request.content.data);
      }
      const subscription = notifications.addNotificationResponseReceivedListener((response) => {
        notifications.clearLastNotificationResponse();
        open(response.notification.request.content.data);
      });
      stop = () => subscription.remove();
      if ((await pushIsOn()) && !pushProblem() && (await notifications.getPermissionsAsync()).granted) await register();
    })().catch((error: unknown) => console.warn("notifications:", error instanceof Error ? error.message : error));
    return () => {
      stopped = true;
      stop?.();
    };
  }, [signedIn]);
}
