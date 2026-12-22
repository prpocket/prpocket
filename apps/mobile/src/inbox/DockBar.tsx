import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "../theme";
import { Icon, type IconName, text } from "../ui";

/** The strip at the bottom of a screen, clear of the home indicator. */
export function Dock({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return <View style={[styles.dock, { backgroundColor: theme.background, borderColor: theme.border, paddingBottom: Math.max(insets.bottom, 12) }]}>{children}</View>;
}

/** The one main action of a screen, always in reach. */
export function DockBar(props: { icon: IconName; label: string; hint: string; onPress: () => void; solid?: boolean; working?: boolean }) {
  const theme = useTheme();
  const { solid = false } = props;
  return (
    <Dock>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${props.label}. ${props.hint}`}
        onPress={props.onPress}
        style={({ pressed }) => [
          styles.bar,
          { backgroundColor: solid ? theme.accent : theme.card, borderColor: theme.accent, opacity: pressed ? 0.8 : 1 },
        ]}
      >
        {props.working ? <ActivityIndicator color={theme.accent} /> : <Icon name={props.icon} size={20} color={solid ? theme.onAccent : theme.accent} />}
        <View style={styles.grow}>
          <Text style={[text.strong, { color: solid ? theme.onAccent : theme.text }]}>{props.label}</Text>
          <Text numberOfLines={1} style={[text.small, { color: solid ? theme.onAccent : theme.muted }]}>
            {props.hint}
          </Text>
        </View>
        <Icon name="chevron-right" color={solid ? theme.onAccent : theme.muted} />
      </Pressable>
    </Dock>
  );
}

const styles = StyleSheet.create({
  dock: { paddingHorizontal: 14, paddingTop: 10, gap: 10, borderTopWidth: StyleSheet.hairlineWidth },
  bar: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1.5, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 10, minHeight: 60 },
  grow: { flex: 1 },
});
