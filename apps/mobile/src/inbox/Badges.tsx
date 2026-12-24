import { StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Icon, type IconName } from "../ui";
import { BADGE_LABEL, knownBadges } from "./logic";
import type { Badge } from "./types";

export const BADGE_ICON: Record<Badge, IconName> = {
  needs_reply: "comment-discussion",
  ci_failing: "x-circle-fill",
  conflict: "alert-fill",
  bot_review: "dependabot",
  approved: "check-circle-fill",
  ci_waiting: "hourglass",
  stale: "clock-fill",
  review_requested: "eye",
  new_commits: "git-commit",
};

export function Badges({ badges }: { badges: readonly Badge[] }) {
  const theme = useTheme();
  const known = knownBadges(badges);
  if (known.length === 0) return null;
  return (
    <View style={styles.badges}>
      {known.map((badge) => (
        <View key={badge} style={[styles.badge, { backgroundColor: theme.badge[badge].background }]}>
          <Icon name={BADGE_ICON[badge]} size={13} color={theme.badge[badge].text} />
          <Text style={[styles.label, { color: theme.badge[badge].text }]}>{BADGE_LABEL[badge]}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  badge: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  label: { fontSize: 13, fontWeight: "600" },
});
