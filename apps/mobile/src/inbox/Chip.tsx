import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";

/** A filter that is on or off. It looks small, but its whole height can be tapped. */
export function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={styles.target}>
      <View style={[styles.chip, { borderColor: on ? theme.accent : theme.border, backgroundColor: on ? theme.accentSoft : theme.card }]}>
        <Text style={[styles.text, { color: on ? theme.accent : theme.muted }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  target: { minHeight: 44, justifyContent: "center" },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5 },
  text: { fontSize: 13, fontWeight: "600" },
});
