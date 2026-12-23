import { Platform } from "react-native";

import { LIQUID } from "./glass";
import { type Theme, useTheme } from "./theme";

/** Left alone, iOS 26 draws the bar and its buttons in glass. Older iOS blurs what scrolls behind, Android has a plain bar. */
export function useHeader() {
  const theme = useTheme();
  return {
    headerShadowVisible: false,
    headerBackButtonDisplayMode: "minimal" as const,
    ...(LIQUID
      ? {}
      : Platform.OS === "ios"
        ? { headerTransparent: true, headerBlurEffect: "systemChromeMaterial" as const, headerLargeStyle: { backgroundColor: "transparent" } }
        : solidHeader(theme)),
  };
}

/** For a page whose own rows stick to the top: they would hide behind a glass bar. */
export const solidHeader = (theme: Theme) => ({ headerTransparent: false, headerBlurEffect: undefined, headerStyle: { backgroundColor: theme.background } });
