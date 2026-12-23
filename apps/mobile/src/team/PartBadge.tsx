import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from "react-native";

import type { AgentId } from "../agents";
import { useTheme, useThemeOf } from "../theme";
import { Icon, type IconName } from "../ui";
import type { Part, TrackStop } from "./team";

export const PART_ICON: Record<Part, IconName> = { planner: "tasklist", coder: "code", tester: "beaker", reviewer: "eye" };

interface Props {
  part: Part;
  /** Missing for the Tester, which has no AI's colour. */
  agent?: AgentId;
  state?: TrackStop["state"];
  /** Without the small mark that says how it ended. */
  plain?: boolean;
  size?: number;
}

/** One of the team, in the colour of its AI. While it works, a ring goes out from it. */
export function PartBadge({ part, agent, state = "waiting", plain = false, size = 44 }: Props) {
  const theme = useTheme();
  const own = useThemeOf(agent ?? "claude");
  const [strong, soft, mark] = agent ? [own.agentStrong, own.agentSoft, own.agent] : [theme.text, theme.raised, theme.text];
  const working = state === "working";
  const idle = state === "waiting" || state === "left";
  const round = { width: size, height: size, borderRadius: size / 2 };
  const small = Math.round(size * 0.42);
  const [icon, color]: [IconName | null, string] =
    state === "done" ? ["check-circle-fill", theme.success] : state === "failed" ? ["x-circle-fill", theme.danger] : state === "stopped" ? ["circle-slash", theme.muted] : [null, ""];
  return (
    <View style={round}>
      {working && <Ring color={agent ? own.agentMark : theme.muted} size={size} />}
      <View style={[round, styles.center, { backgroundColor: working ? strong : idle ? theme.raised : soft }]}>
        <Icon name={PART_ICON[part]} size={Math.round(size * 0.42)} color={working ? (agent ? "#ffffff" : theme.background) : idle ? theme.muted : mark} />
      </View>
      {icon && !plain && (
        <View style={[styles.mark, { width: small, height: small, borderRadius: small / 2, backgroundColor: theme.card }]}>
          <Icon name={icon} size={small - 3} color={color} />
        </View>
      )}
    </View>
  );
}

const WAVE_MS = 1_900;

/** Still for people who asked their phone for less movement. */
function Ring({ color, size }: { color: string; size: number }) {
  const [wave] = useState(() => new Animated.Value(0));
  const [still, setStill] = useState(true);
  useEffect(() => {
    let current = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (reduced) => current && setStill(reduced),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    if (still) return;
    const loop = Animated.loop(Animated.timing(wave, { toValue: 1, duration: WAVE_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [still, wave]);
  const shape = { borderRadius: size / 2, borderWidth: 2, borderColor: color };
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        shape,
        still
          ? { opacity: 0.5, transform: [{ scale: 1.16 }] }
          : { opacity: wave.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }), transform: [{ scale: wave.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5] }) }] },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  mark: { position: "absolute", right: -3, bottom: -3, alignItems: "center", justifyContent: "center" },
});
