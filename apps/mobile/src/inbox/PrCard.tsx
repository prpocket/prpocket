import { Pressable, StyleSheet, Text, View } from "react-native";

import { go } from "../go";
import { useTheme } from "../theme";
import { Avatar, Icon, text } from "../ui";
import { Badges } from "./Badges";
import { BADGE_LABEL, knownBadges, RUN_LABEL, timeAgo } from "./logic";
import type { PrSummary } from "./types";

export function PrCard({ pr, now }: { pr: PrSummary; now: number }) {
  const theme = useTheme();
  const where = `${pr.owner}/${pr.repo} #${pr.number}`;
  const run = pr.activeRun ? RUN_LABEL[pr.activeRun.state] : null;
  const updated = timeAgo(pr.updatedAt, now);
  const author = pr.role === "reviewer" ? pr.author : undefined;
  const spoken = [pr.title, where, author && `opened by ${author}`, ...knownBadges(pr.badges).map((b) => BADGE_LABEL[b]), run, pr.muted && "notifications muted", `updated ${updated}`];

  return (
    <Pressable
      accessible
      accessibilityRole="button"
      accessibilityLabel={spoken.filter(Boolean).join(", ")}
      accessibilityHint="Opens the pull request"
      onPress={() => go({ pathname: "/pr/[id]", params: { id: pr.id } })}
      style={({ pressed }) => [
        styles.card,
        { backgroundColor: theme.card, borderColor: theme.border },
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.row}>
        <Avatar login={pr.owner} size={20} />
        <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.muted }]}>
          {pr.repo} #{pr.number}
        </Text>
        {pr.muted && <Icon name="bell-slash" size={14} color={theme.muted} />}
        <Text style={[text.small, { color: theme.muted }]}>{updated}</Text>
      </View>
      <Text numberOfLines={3} style={[text.strong, { color: theme.text }]}>
        {pr.title}
      </Text>
      {author && (
        <View style={styles.row}>
          <Avatar login={author} size={18} />
          <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.muted }]}>
            Opened by {author}
          </Text>
        </View>
      )}
      <Badges badges={pr.badges} />
      {run && (
        <View style={styles.row}>
          <Icon name="sparkle-fill" size={14} color={theme.claudeMark} />
          <Text style={[text.small, { color: theme.claude, fontWeight: "600" }]}>{run}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 16, gap: 10 },
  pressed: { transform: [{ scale: 0.98 }] },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1 },
});
