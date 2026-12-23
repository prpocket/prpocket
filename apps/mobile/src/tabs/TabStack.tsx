import { Stack } from "expo-router";
import { Platform } from "react-native";

import { useHeader } from "../header";
import { BigTitle } from "../page";

/** Gives a tab its own title bar, large on iOS until the user scrolls. */
export function TabStack({ title }: { title: string }) {
  return (
    <BigTitle value={Platform.OS === "ios" ? title : ""}>
      <Stack screenOptions={useHeader()}>
        <Stack.Screen name="index" options={{ title }} />
      </Stack>
    </BigTitle>
  );
}
