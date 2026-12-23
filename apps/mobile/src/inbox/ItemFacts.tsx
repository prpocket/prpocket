import { StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Icon, text } from "../ui";
import { labelColor } from "./labels";
import type { Label } from "./types";

/** The labels of an issue or pull request, and who is assigned. Nothing when it has neither. */
export function ItemFacts({ labels = [], assignees = [] }: { labels?: Label[]; assignees?: string[] }) {
  const theme = useTheme();
  if (labels.length + assignees.length === 0) return null;
  return (
    <View style={styles.all}>
      {labels.map((label) => (
        <View key={label.name} style={[styles.label, { borderColor: theme.border }]}>
          <View style={[styles.dot, { backgroundColor: labelColor(label.color, theme.muted) }]} />
          <Text numberOfLines={1} style={[styles.name, { color: theme.muted }]}>
            {label.name}
          </Text>
        </View>
      ))}
      {assignees.length > 0 && (
        <View style={styles.people}>
          <Icon name="person" size={13} color={theme.muted} />
          <Text style={[text.small, styles.shrink, { color: theme.muted }]}>Assigned to {assignees.join(", ")}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  all: { flexDirection: "row", flexWrap: "wrap", columnGap: 8, rowGap: 6 },
  label: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, maxWidth: "100%" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: { fontSize: 12, fontWeight: "600", flexShrink: 1 },
  people: { flexDirection: "row", alignItems: "center", gap: 5, maxWidth: "100%" },
  shrink: { flexShrink: 1 },
});
