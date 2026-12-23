import { Pressable, StyleSheet, Text, View } from "react-native";

import { feelChoice } from "./haptics";
import { useTheme } from "./theme";
import { Icon, type IconName, text } from "./ui";

interface Option<Key extends string> {
  key: Key;
  label: string;
  icon?: IconName;
  /** Something is wrong there. */
  alert?: boolean;
  /** How many things wait there. */
  count?: number;
  hint?: string;
}

interface Props<Key extends string> {
  options: Option<Key>[];
  value: Key;
  onChange: (key: Key) => void;
  /** What a screen reader calls each one. */
  role?: "tab" | "radio";
  /** What the choice is about, for a screen reader. */
  label?: string;
  disabled?: boolean;
}

/** One choice out of a few that always show. */
export function Segmented<Key extends string>({ options, value, onChange, role = "tab", label: about, disabled = false }: Props<Key>) {
  const theme = useTheme();
  return (
    <View accessibilityRole={role === "tab" ? "tablist" : "radiogroup"} accessibilityLabel={about} style={[styles.track, { backgroundColor: theme.raised }]}>
      {options.map(({ key, label, icon, alert, count, hint }) => {
        const on = key === value;
        return (
          <Pressable
            key={key}
            accessibilityRole={role}
            accessibilityState={role === "tab" ? { selected: on, disabled } : { checked: on, disabled }}
            accessibilityLabel={count ? `${label}, ${count} waiting for you` : undefined}
            accessibilityHint={hint}
            disabled={disabled}
            onPress={() => {
              if (!on) feelChoice();
              onChange(key);
            }}
            style={[styles.option, on && { backgroundColor: theme.thumb, boxShadow: "0 1px 5px rgba(10,10,40,0.16)" }]}
          >
            {icon && <Icon name={icon} color={on ? theme.accent : theme.muted} />}
            <Text numberOfLines={1} style={[text.small, styles.label, { color: on ? theme.text : theme.muted }]}>
              {label}
            </Text>
            {alert && <View style={[styles.dot, { backgroundColor: theme.danger }]} />}
            {Boolean(count) && (
              <View style={[styles.count, { backgroundColor: theme.accentStrong }]}>
                <Text style={styles.countText}>{count}</Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

/** A small filter. It looks small, but 44 points of height can be tapped. */
export function Chip({ label, on, onPress, hint }: { label: string; on: boolean; onPress: () => void; hint?: string }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint}
      accessibilityState={{ selected: on }}
      onPress={() => {
        feelChoice();
        onPress();
      }}
      style={styles.target}
    >
      <View style={[styles.chip, { backgroundColor: on ? theme.accentStrong : theme.raised }]}>
        <Text style={[styles.chipText, { color: on ? "#ffffff" : theme.text }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: "row", borderRadius: 999, padding: 4 },
  option: { flex: 1, minHeight: 40, borderRadius: 999, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  label: { fontWeight: "600" },
  dot: { width: 7, height: 7, borderRadius: 4 },
  count: { minWidth: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: "center" },
  countText: { color: "#ffffff", fontSize: 12, lineHeight: 20, fontWeight: "700" },
  target: { minHeight: 44, justifyContent: "center" },
  chip: { borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  chipText: { fontSize: 14, fontWeight: "600" },
});
