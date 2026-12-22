import { router } from "expo-router";
import { Pressable, StyleSheet, Text } from "react-native";

import { useTheme } from "../theme";
import { Badges } from "./Badges";
import { BADGE_LABEL, knownBadges, RUN_LABEL, timeAgo } from "./logic";
import type { PrSummary } from "./types";

/** `openable` is false for sample data, which has no detail to show. */
export function PrCard({ pr, now, openable }: { pr: PrSummary; now: number; openable: boolean }) {
  const theme = useTheme();
  const where = `${pr.owner}/${pr.repo} #${pr.number}`;
  const badges = knownBadges(pr.badges);
  const run = pr.activeRun ? RUN_LABEL[pr.activeRun.state] : null;
  const updated = `Updated ${timeAgo(pr.updatedAt, now)}`;

  return (
    <Pressable
      accessible
      accessibilityRole={openable ? "button" : undefined}
      accessibilityLabel={[pr.title, where, ...badges.map((b) => BADGE_LABEL[b]), run, updated].filter(Boolean).join(", ")}
      accessibilityHint={openable ? "Shows checks and comments" : undefined}
      onPress={openable ? () => router.push({ pathname: "/pr/[id]", params: { id: pr.id } }) : undefined}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.card, borderColor: theme.border, opacity: pressed && openable ? 0.7 : 1 },
      ]}
    >
      <Text style={[styles.small, { color: theme.muted }]}>{where}</Text>
      <Text style={[styles.title, { color: theme.text }]}>{pr.title}</Text>
      <Badges badges={pr.badges} />
      {run && <Text style={[styles.small, { color: theme.accent }]}>{run}</Text>}
      <Text style={[styles.small, { color: theme.muted }]}>{updated}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 6 },
  title: { fontSize: 17, fontWeight: "600" },
  small: { fontSize: 14 },
});
