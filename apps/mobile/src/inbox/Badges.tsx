import { StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { BADGE_LABEL, knownBadges } from "./logic";
import type { Badge } from "./types";

export function Badges({ badges }: { badges: readonly Badge[] }) {
  const theme = useTheme();
  const known = knownBadges(badges);
  if (known.length === 0) return null;
  return (
    <View style={styles.badges}>
      {known.map((badge) => (
        <Text
          key={badge}
          style={[styles.badge, { backgroundColor: theme.badge[badge].background, color: theme.badge[badge].text }]}
        >
          {BADGE_LABEL[badge]}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  badge: { fontSize: 13, fontWeight: "600", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: "hidden" },
});
