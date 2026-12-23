import { Stack } from "expo-router";

import { useHeader } from "../header";

/** Gives a tab its own title bar, large on iOS until the user scrolls. */
export function TabStack({ title }: { title: string }) {
  return (
    <Stack screenOptions={{ ...useHeader(), headerLargeTitleEnabled: true }}>
      <Stack.Screen name="index" options={{ title }} />
    </Stack>
  );
}
