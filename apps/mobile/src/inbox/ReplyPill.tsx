import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Icon, text } from "../ui";

/** Looks like the box it opens. */
export function ReplyPill({ onPress, fill = false }: { onPress: () => void; fill?: boolean }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Reply to Claude" onPress={onPress} style={({ pressed }) => [styles.pill, fill && styles.fill, { backgroundColor: theme.card, borderColor: theme.claudeMark }, pressed && styles.pressed]}>
      <Text numberOfLines={1} style={[text.body, styles.grow, { color: theme.muted }]}>
        Reply to Claude…
      </Text>
      <View style={[styles.arrow, { backgroundColor: theme.claudeStrong }]}>
        <Icon name="arrow-up" size={18} color="#ffffff" />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", minHeight: 50, borderRadius: 999, borderWidth: 1.5, paddingLeft: 18, paddingRight: 6 },
  fill: { flex: 1.6 },
  arrow: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  pressed: { transform: [{ scale: 0.98 }] },
  grow: { flex: 1 },
});
