import { type ReactNode, useMemo, useState } from "react";
import { Animated, PanResponder, StyleSheet, Text, useWindowDimensions, View } from "react-native";

import { useTheme } from "../theme";
import { Icon, text } from "../ui";

/** From here on, letting go clears it. */
const FAR = 110;
/** A quick flick needs less. */
const SHORT = 40;
const FAST = 0.5;

/** A row that can be pushed to the left to clear it. Its own button does the same. `onClear` must stay the same function. */
export function NewsSwipe({ id, onClear, children }: { id: string; onClear: (id: string) => void; children: ReactNode }) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const [x] = useState(() => new Animated.Value(0));
  const responder = useMemo(() => {
    const back = () => Animated.spring(x, { toValue: 0, bounciness: 0, useNativeDriver: false }).start();
    return PanResponder.create({
      // Clearly sideways, so that scrolling is never mistaken for it.
      onMoveShouldSetPanResponder: (_, { dx, dy }) => dx < -10 && Math.abs(dx) > 2 * Math.abs(dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, { dx }) => x.setValue(Math.min(0, dx)),
      onPanResponderRelease: (_, { dx, vx }) => {
        if (dx > -FAR && !(dx < -SHORT && vx < -FAST)) return back();
        Animated.timing(x, { toValue: -width, duration: 160, useNativeDriver: false }).start(() => onClear(id));
      },
      onPanResponderTerminate: back,
    });
  }, [x, id, onClear, width]);
  // Hidden at rest, or its colour would show at the round corners.
  const opacity = x.interpolate({ inputRange: [-1, 0], outputRange: [1, 0], extrapolate: "clamp" });
  return (
    <View>
      <Animated.View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[styles.under, { backgroundColor: theme.badge.approved.background, opacity }]}>
        <Icon name="check" size={20} color={theme.badge.approved.text} />
        <Text style={[text.small, styles.label, { color: theme.badge.approved.text }]}>Done</Text>
      </Animated.View>
      <Animated.View {...responder.panHandlers} style={{ transform: [{ translateX: x }] }}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  under: { ...StyleSheet.absoluteFill, borderRadius: 24, flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 6, paddingHorizontal: 22 },
  label: { fontWeight: "600" },
});
