import { Stack } from "expo-router";
import type { ComponentType } from "react";
import { Platform } from "react-native";

import { useHeader } from "../header";
import { BigTitle } from "../page";

/** Gives a tab its own title bar, large on iOS until the user scrolls. `right`: a control in that bar. */
export function TabStack({ title, right: Right }: { title: string; right?: ComponentType }) {
  return (
    <BigTitle value={Platform.OS === "ios" ? title : ""}>
      <Stack screenOptions={useHeader()}>
        <Stack.Screen name="index" options={{ title, headerRight: Right && (() => <Right />) }} />
      </Stack>
    </BigTitle>
  );
}
