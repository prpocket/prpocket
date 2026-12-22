import { Linking, Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { BADGE_LABEL, knownBadges, RUN_LABEL, timeAgo } from "./logic";
import type { PrSummary } from "./types";

/** `openable` is false for sample data, whose links lead nowhere. */
export function PrCard({ pr, now, openable }: { pr: PrSummary; now: number; openable: boolean }) {
  const theme = useTheme();
  const where = `${pr.owner}/${pr.repo} #${pr.number}`;
  const badges = knownBadges(pr.badges);
  const run = pr.activeRun ? RUN_LABEL[pr.activeRun.state] : null;
  const updated = `Updated ${timeAgo(pr.updatedAt, now)}`;
  const canOpen = openable && pr.url.startsWith("https://github.com/");

  return (
    <Pressable
      accessible
      accessibilityRole={canOpen ? "link" : undefined}
      accessibilityLabel={[pr.title, where, ...badges.map((b) => BADGE_LABEL[b]), run, updated].filter(Boolean).join(", ")}
      accessibilityHint={canOpen ? "Opens the pull request on GitHub" : undefined}
      onPress={canOpen ? () => void Linking.openURL(pr.url) : undefined}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.card, borderColor: theme.border, opacity: pressed && canOpen ? 0.7 : 1 },
      ]}
    >
      <Text style={[styles.small, { color: theme.muted }]}>{where}</Text>
      <Text style={[styles.title, { color: theme.text }]}>{pr.title}</Text>
      {badges.length > 0 && (
        <View style={styles.badges}>
          {badges.map((badge) => (
            <Text
              key={badge}
              style={[styles.badge, { backgroundColor: theme.badge[badge].background, color: theme.badge[badge].text }]}
            >
              {BADGE_LABEL[badge]}
            </Text>
          ))}
        </View>
      )}
      {run && <Text style={[styles.small, { color: theme.accent }]}>{run}</Text>}
      <Text style={[styles.small, { color: theme.muted }]}>{updated}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 6 },
  title: { fontSize: 17, fontWeight: "600" },
  small: { fontSize: 14 },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  badge: { fontSize: 13, fontWeight: "600", paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: "hidden" },
});
