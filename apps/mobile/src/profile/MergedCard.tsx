import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { timeAgo } from "../inbox/logic";
import { useTheme } from "../theme";
import { Card, Icon, openLink, SectionTitle, text, TextButton } from "../ui";
import { type MergedLately, type MergedPull, weekText } from "./merged";
import { many } from "./profile";
import { ShareSheet } from "./ShareSheet";

const SHOWN = 10;

/** What public projects merged in the last 30 days, and the last week of it to share. Nothing at all when that is nothing. */
export function MergedCard({ merged, now }: { merged: MergedLately; now: number }) {
  const theme = useTheme();
  const [sharing, setSharing] = useState(false);
  const { pulls, total } = merged;
  const week = weekText(merged, now);
  if (pulls.length === 0) return null;
  return (
    <>
      <SectionTitle>Merged lately</SectionTitle>
      <Card style={styles.list}>
        <Text style={[text.small, styles.total, { color: theme.muted }]}>
          {many(total, "pull request")} in the last 30 days{total > SHOWN ? `. The newest ${Math.min(SHOWN, pulls.length)}:` : ""}
        </Text>
        {pulls.slice(0, SHOWN).map((pull) => (
          <Row key={pull.url} pull={pull} now={now} />
        ))}
        {week && <TextButton icon="share-android" label="Share my week" onPress={() => setSharing(true)} />}
      </Card>
      {sharing && week && <ShareSheet title="Share my week" message={week} onClose={() => setSharing(false)} />}
    </>
  );
}

function Row({ pull, now }: { pull: MergedPull; now: number }) {
  const theme = useTheme();
  const { owner, repo, number, title, url, mergedAt } = pull;
  const facts = `${owner}/${repo} #${number}`;
  const when = timeAgo(mergedAt, now);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${title}, ${facts}, merged ${when}`}
      accessibilityHint="Opens GitHub"
      onPress={() => openLink(url)}
      style={({ pressed }) => [styles.row, { borderColor: theme.border, opacity: pressed ? 0.5 : 1 }]}
    >
      <Icon name="git-merge" size={18} color={theme.accent} />
      <View style={styles.words}>
        <Text numberOfLines={2} style={[text.strong, { color: theme.text }]}>
          {title}
        </Text>
        <View style={styles.facts}>
          <Text numberOfLines={1} style={[text.small, styles.shrink, { color: theme.muted }]}>
            {facts}
          </Text>
          <Text style={[text.small, { color: theme.muted }]}>· {when}</Text>
        </View>
      </View>
      <Icon name="chevron-right" color={theme.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { paddingVertical: 8, gap: 0 },
  total: { paddingVertical: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingVertical: 12, borderTopWidth: StyleSheet.hairlineWidth },
  words: { flex: 1, gap: 3 },
  facts: { flexDirection: "row", gap: 5 },
  shrink: { flexShrink: 1 },
});
