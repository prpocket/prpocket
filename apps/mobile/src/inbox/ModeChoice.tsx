import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Icon, text } from "../ui";
import type { RunMode } from "./types";

const MODES: { mode: RunMode; label: string; icon: "pencil" | "comment-discussion" }[] = [
  { mode: "change", label: "Change code", icon: "pencil" },
  { mode: "ask", label: "Just ask", icon: "comment-discussion" },
];

/** Whether Claude may edit, or only reads and answers. */
export function ModeChoice({ mode, onMode }: { mode: RunMode; onMode: (mode: RunMode) => void }) {
  const theme = useTheme();
  return (
    <View accessibilityRole="radiogroup" style={[styles.bar, { backgroundColor: theme.raised }]}>
      {MODES.map((m) => {
        const on = m.mode === mode;
        return (
          <Pressable
            key={m.mode}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onMode(m.mode)}
            style={[styles.option, on && { backgroundColor: theme.card }]}
          >
            <Icon name={m.icon} color={on ? theme.accent : theme.muted} />
            <Text style={[text.small, { color: on ? theme.text : theme.muted, fontWeight: "600" }]}>{m.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", borderRadius: 12, padding: 3 },
  option: { flex: 1, minHeight: 42, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center", borderRadius: 10 },
});
