// The small parts every screen shares.
import Octicons from "@expo/vector-icons/Octicons";
import { type ComponentProps, type ReactNode, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Image, Linking, Pressable, type PressableProps, StyleSheet, Switch, Text, type TextStyle, View, type ViewStyle } from "react-native";

import { AgentMark } from "./AgentMark";
import { type Theme, useTheme } from "./theme";

export type IconName = ComponentProps<typeof Octicons>["name"];

/** The sparkle stands for the AI, so it is drawn as the AI's own mark, and what carries it has the AI's colour. */
export const isAgents = (icon?: IconName) => icon === "sparkle-fill";

export const Icon = ({ name, size = 16, color }: { name: IconName; size?: number; color: string }) =>
  isAgents(name) ? <AgentMark size={size} color={color} /> : <Octicons name={name} size={size} color={color} accessible={false} importantForAccessibility="no" />;

/** An icon in front of a line of text, on the pages that explain the app. */
export const markColor = (icon: IconName, theme: Theme) => (isAgents(icon) ? theme.agentMark : theme.accent);

/** Links can come from other people, so only web addresses open. */
export const openLink = (url: string) => {
  if (url.startsWith("https://")) void Linking.openURL(url);
};

/** `letter`: the name isn't a GitHub username, so there is no picture to look for. */
export function Avatar({ login, size = 24, letter = false }: { login: string; size?: number; letter?: boolean }) {
  const theme = useTheme();
  const [failed, setFailed] = useState(false);
  const name = login.replace(/\[bot\]$/, "");
  const shape = { width: size, height: size, borderRadius: size / 2, backgroundColor: theme.raised };
  if (failed || letter || !/^[a-z\d-]+$/i.test(name)) {
    return (
      <View style={[shape, styles.center]}>
        <Text style={{ color: theme.muted, fontSize: size * 0.45, fontWeight: "700" }}>{(name[0] ?? "?").toUpperCase()}</Text>
      </View>
    );
  }
  return <Image accessible={false} source={{ uri: `https://github.com/${name}.png?size=${size > 40 ? 240 : 80}` }} onError={() => setFailed(true)} style={shape} />;
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const theme = useTheme();
  return <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }, style]}>{children}</View>;
}

/** A card that is one button. It gives way a little under the finger, unless the phone asks for less motion. */
export function PressCard({ children, style, ...props }: Omit<PressableProps, "children" | "style" | "onPressIn" | "onPressOut"> & { children: ReactNode; style?: ViewStyle }) {
  const theme = useTheme();
  const [scale] = useState(() => new Animated.Value(1));
  const held = useRef(false);
  const spring = (toValue: number) => Animated.spring(scale, { toValue, speed: 40, bounciness: 4, useNativeDriver: true }).start();
  const hold = () => {
    held.current = true;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (reduced) => {
        if (!reduced && held.current) spring(0.98);
      },
      () => undefined,
    );
  };
  const letGo = () => {
    held.current = false;
    spring(1);
  };
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        accessibilityRole="button"
        {...props}
        onPressIn={hold}
        onPressOut={letGo}
        style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: theme.border }, style]}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

/** What a card is about, as an icon on a soft circle. */
export const Mark = ({ icon, background, text: color }: { icon: IconName; background: string; text: string }) => (
  <View style={[styles.mark, styles.center, { backgroundColor: background }]}>
    <Icon name={icon} size={18} color={color} />
  </View>
);

export function SectionTitle({ children, count }: { children: string; count?: number }) {
  const theme = useTheme();
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={[styles.sectionText, { color: theme.text }]}>
        {children}
      </Text>
      {count !== undefined && <Text style={[styles.sectionText, { color: theme.muted }]}>{count}</Text>}
    </View>
  );
}

export function TextButton(props: { label: string; icon?: IconName; onPress: () => void; color?: string; link?: boolean; disabled?: boolean }) {
  const theme = useTheme();
  const color = props.color ?? (isAgents(props.icon) ? theme.agent : theme.accent);
  return (
    <Pressable
      accessibilityRole={props.link ? "link" : "button"}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      hitSlop={12}
      onPress={props.onPress}
      style={({ pressed }) => [styles.textButton, { opacity: pressed || props.disabled ? 0.5 : 1 }]}
    >
      {props.icon && <Icon name={props.icon} color={color} />}
      <Text style={[styles.textButtonLabel, { color }]}>{props.label}</Text>
    </Pressable>
  );
}

/** A switch that sits in the middle of its row. Left alone it sticks to the top on iOS. */
export function Toggle({ label, ...props }: { label: string; value: boolean; onValueChange: (on: boolean) => void; disabled?: boolean }) {
  const theme = useTheme();
  return <Switch accessibilityLabel={label} trackColor={{ true: theme.accent }} style={styles.toggle} {...props} />;
}

export const text = {
  title: { fontSize: 24, fontWeight: "800", lineHeight: 30, letterSpacing: -0.4 },
  body: { fontSize: 16, lineHeight: 23 },
  strong: { fontSize: 16, lineHeight: 22, fontWeight: "600" },
  small: { fontSize: 14, lineHeight: 19 },
} satisfies Record<string, TextStyle>;

/** The size of a `Mark`. */
export const MARK = 38;

const styles = StyleSheet.create({
  toggle: { alignSelf: "center" },
  center: { alignItems: "center", justifyContent: "center" },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 18, gap: 12 },
  mark: { width: MARK, height: MARK, borderRadius: MARK / 2 },
  section: { flexDirection: "row", gap: 8, paddingTop: 16, paddingBottom: 2, paddingHorizontal: 8 },
  sectionText: { fontSize: 17, fontWeight: "700", letterSpacing: -0.2 },
  textButton: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28 },
  textButtonLabel: { flexShrink: 1, fontSize: 15, fontWeight: "600" },
});
