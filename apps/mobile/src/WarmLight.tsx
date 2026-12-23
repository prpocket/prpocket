import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet } from "react-native";

import { useTheme } from "./theme";

/** Claude's orange along the edges of the screen, slowly brighter and dimmer while it works. Touches go through it. */
export function WarmLight({ on }: { on: boolean }) {
  const theme = useTheme();
  const [light] = useState(() => new Animated.Value(0));
  /** Stays until it has faded out. */
  const [shown, setShown] = useState(on);
  if (on && !shown) setShown(true);

  useEffect(() => {
    if (!shown) return;
    const to = (toValue: number, duration: number) => Animated.timing(light, { toValue, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    let stopped = false;
    if (!on) {
      to(0, 900).start(({ finished }) => finished && !stopped && setShown(false));
    } else {
      void AccessibilityInfo.isReduceMotionEnabled()
        .catch(() => false)
        .then((still) => {
          if (stopped) return;
          to(still ? 0.7 : 1, 900).start(({ finished }) => {
            if (finished && !still && !stopped) Animated.loop(Animated.sequence([to(0.4, 1900), to(1, 1900)])).start();
          });
        });
    }
    return () => {
      stopped = true;
      light.stopAnimation();
    };
  }, [on, shown, light]);

  if (!shown) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { opacity: light, boxShadow: theme.claudeEdge }]}
    />
  );
}
