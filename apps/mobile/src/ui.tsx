// The small parts every screen shares.
import Octicons from "@expo/vector-icons/Octicons";
import { type ComponentProps, type ReactNode, useState } from "react";
import { Image, Linking, Pressable, StyleSheet, Switch, Text, type TextStyle, View, type ViewStyle } from "react-native";

import { type Theme, useTheme } from "./theme";

export type IconName = ComponentProps<typeof Octicons>["name"];

export const Icon = ({ name, size = 16, color }: { name: IconName; size?: number; color: string }) => (
  <Octicons name={name} size={size} color={color} accessible={false} importantForAccessibility="no" />
);

/** The sparkle stands for Claude, so what carries it has Claude's colour. */
export const isAgents = (icon?: IconName) => icon === "sparkle-fill";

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

const styles = StyleSheet.create({
  toggle: { alignSelf: "center" },
  center: { alignItems: "center", justifyContent: "center" },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 18, gap: 12 },
  section: { flexDirection: "row", gap: 8, paddingTop: 16, paddingBottom: 2, paddingHorizontal: 8 },
  sectionText: { fontSize: 17, fontWeight: "700", letterSpacing: -0.2 },
  textButton: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28 },
  textButtonLabel: { flexShrink: 1, fontSize: 15, fontWeight: "600" },
});
