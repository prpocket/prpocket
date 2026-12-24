import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from "react-native";

import { useAgent } from "./agent";
import type { AgentId } from "./agents";
import { gatherOf, type MarkState, RAYS, WAVE_AT, waveOf } from "./mark";
import { useThemeOf } from "./theme";

/** A straight line that repeats while anything uses it. All marks share it, so they move together and the phone runs it only once. */
function clock(duration: number) {
  const value = new Animated.Value(0);
  let loop: Animated.CompositeAnimation | null = null;
  let users = 0;
  const use = () => {
    users++;
    if (!loop) {
      value.setValue(0);
      loop = Animated.loop(Animated.timing(value, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }));
      loop.start();
    }
    return () => {
      users--;
      if (users > 0) return;
      loop?.stop();
      loop = null;
    };
  };
  return { value, use };
}

const turn = clock(12_000);
const wave = clock(1_800);
const gather = clock(2_600);
const POP_MS = 420;

const rotate = turn.value.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
const movesOf = (id: AgentId) =>
  RAYS[id].map(({ delay }, i, all) => {
    const inputRange = gatherOf(i, all.length);
    return {
      working: {
        opacity: wave.value.interpolate({ inputRange: WAVE_AT, outputRange: waveOf(delay, 0.4) }),
        scale: wave.value.interpolate({ inputRange: WAVE_AT, outputRange: waveOf(delay, 0.8) }),
      },
      starting: {
        opacity: gather.value.interpolate({ inputRange, outputRange: [0.15, 0.15, 1, 1, 0.15] }),
        scale: gather.value.interpolate({ inputRange, outputRange: [0.6, 0.6, 1, 1, 0.6] }),
      },
    };
  });
const MOVES = { claude: movesOf("claude"), codex: movesOf("codex"), gemini: movesOf("gemini") };

interface Props {
  state?: MarkState;
  size?: number;
  /** Missing for the one this part of the screen is about. */
  agent?: AgentId;
  /** Instead of the AI's own colour, on a coloured background. */
  color?: string;
}

/** The AI, in its own shape and colour. Screen readers skip it, so the words beside it must say the state. */
export function AgentMark({ state = "idle", size = 18, agent, color }: Props) {
  const { id: scoped } = useAgent();
  const id = agent ?? scoped;
  const theme = useThemeOf(id);
  const [pop] = useState(() => new Animated.Value(0));
  /** For people who asked their phone for less movement, and until that is known. */
  const [still, setStill] = useState(true);
  const moves = state !== "idle" && state !== "failed";

  useEffect(() => {
    if (!moves) return;
    let current = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (reduced) => current && setStill(reduced),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [moves]);
  useEffect(() => {
    if (still) return;
    if (state === "starting") return gather.use();
    if (state === "working") {
      const ends = [turn.use(), wave.use()];
      return () => ends.forEach((end) => end());
    }
    if (state !== "done") return;
    pop.setValue(0);
    const once = Animated.timing(pop, { toValue: 1, duration: POP_MS, easing: Easing.inOut(Easing.sin), useNativeDriver: true });
    once.start();
    return () => once.stop();
  }, [state, still, pop]);

  const whole = still
    ? undefined
    : state === "working"
      ? { transform: [{ rotate }] }
      : state === "done"
        ? { transform: [{ scale: pop.interpolate({ inputRange: [0, 0.45, 1], outputRange: [1, 1.18, 1] }) }] }
        : undefined;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width: size, height: size }, state === "failed" && styles.failed]}
    >
      {/* Made anew for another state, so nothing of a stopped animation stays behind. */}
      <Animated.View key={still ? "still" : state} style={[StyleSheet.absoluteFill, whole]}>
        {RAYS[id].map(({ angle, inner, length, width }, i) => {
          const move = !still && (state === "working" || state === "starting") ? MOVES[id][i]![state] : null;
          return (
            <Animated.View
              key={angle}
              style={{
                position: "absolute",
                left: (size * (1 - width)) / 2,
                top: (size * (1 - length)) / 2,
                width: size * width,
                height: size * length,
                borderRadius: (size * width) / 2,
                backgroundColor: color ?? (state === "failed" ? theme.muted : theme.agentMark),
                opacity: move?.opacity ?? 1,
                transform: [{ rotate: `${angle}deg` }, { translateY: -size * (inner + length / 2) }, { scale: move?.scale ?? 1 }],
              }}
            />
          );
        })}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  failed: { opacity: 0.7 },
});
