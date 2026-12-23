import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet } from "react-native";

/** One full breath: brighter, dimmer and back. */
const BREATH_MS = 5_600;
const COME_MS = 1_400;
const GO_MS = 1_800;

// All screens share one breath, so going from page to page doesn't start it over.
const breath = new Animated.Value(0);
let breathing: Animated.CompositeAnimation | null = null;
let users = 0;

/** A single straight line that repeats, so the phone draws it on its own, without a stop where it turns. */
function startBreath(): () => void {
  users++;
  if (!breathing) {
    breath.setValue(0);
    breathing = Animated.loop(Animated.timing(breath, { toValue: 1, duration: BREATH_MS, easing: Easing.linear, useNativeDriver: true }));
    breathing.start();
  }
  return () => {
    users--;
    if (users > 0) return;
    breathing?.stop();
    breathing = null;
  };
}

// The line bent into a wave, between 55% and 100%.
const POINTS = Array.from({ length: 25 }, (_, i) => i / 24);
const wave = breath.interpolate({ inputRange: POINTS, outputRange: POINTS.map((at) => 0.775 + 0.225 * Math.cos(2 * Math.PI * at)) });

/** The agent's colour along the edges of the screen, slowly brighter and dimmer while it works. Touches go through it. */
export function WarmLight({ on, edge }: { on: boolean; edge: string }) {
  // A page that opens while the agent works already has its light.
  const [presence] = useState(() => new Animated.Value(on ? 1 : 0));
  /** Stays until it has faded out. */
  const [shown, setShown] = useState(on);
  const [still, setStill] = useState(true);
  if (on && !shown) setShown(true);

  useEffect(() => {
    if (!shown) return;
    let current = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (reduced) => current && setStill(reduced),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [shown]);
  useEffect(() => (shown && !still ? startBreath() : undefined), [shown, still]);
  useEffect(() => {
    if (!shown) return;
    const change = Animated.timing(presence, { toValue: on ? 1 : 0, duration: on ? COME_MS : GO_MS, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    change.start(({ finished }) => finished && !on && setShown(false));
    return () => change.stop();
  }, [on, shown, presence]);

  if (!shown) return null;
  return (
    <Animated.View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[StyleSheet.absoluteFill, { opacity: presence }]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: still ? 0.8 : wave, boxShadow: edge }]} />
    </Animated.View>
  );
}
