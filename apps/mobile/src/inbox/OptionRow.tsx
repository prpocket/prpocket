import { Children, type ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Icon, type IconName, text } from "../ui";

/** Things that can be done, one under the other in one box. */
export function Options({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const rows = Children.toArray(children);
  if (rows.length === 0) return null;
  return (
    <View style={[styles.box, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {rows.map((row, i) => (
        <View key={i} style={i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border }}>
          {row}
        </View>
      ))}
    </View>
  );
}

interface Props {
  icon: IconName;
  label: string;
  /** What it is set to now. */
  value?: string;
  /** Leaves the app for GitHub's page. */
  outside?: boolean;
  danger?: boolean;
  busy?: boolean;
  disabled?: boolean;
  onPress: () => void;
}

export function OptionRow({ icon, label, value, outside = false, danger = false, busy = false, disabled = false, onPress }: Props) {
  const theme = useTheme();
  const color = danger ? theme.danger : theme.text;
  return (
    <Pressable
      accessibilityRole={outside ? "link" : "button"}
      accessibilityLabel={value ? `${label}, ${value}` : label}
      accessibilityHint={outside ? "Opens GitHub" : undefined}
      accessibilityState={{ disabled: disabled || busy, busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? theme.raised : undefined, opacity: disabled ? 0.5 : 1 }]}
    >
      <Icon name={icon} size={18} color={danger ? theme.danger : theme.accent} />
      <Text style={[text.body, styles.grow, { color }]}>{label}</Text>
      {value && (
        <Text numberOfLines={1} style={[text.small, styles.value, { color: theme.muted }]}>
          {value}
        </Text>
      )}
      {busy ? <ActivityIndicator size="small" color={theme.muted} /> : <Icon name={outside ? "link-external" : "chevron-right"} color={theme.muted} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: 1, borderRadius: 24, overflow: "hidden" },
  row: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  grow: { flex: 1 },
  value: { flexShrink: 1, maxWidth: "45%" },
});
