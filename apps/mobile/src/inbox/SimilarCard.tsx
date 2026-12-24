import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { go } from "../go";
import { useTheme } from "../theme";
import { Card, Icon, type IconName, text, TextButton } from "../ui";
import { pendingId } from "./known";
import { timeAgo } from "./logic";
import { knownNow } from "./remember";
import { prSource } from "./source";
import type { IssueView, SimilarIssue } from "./types";

const LOOK: Record<SimilarIssue["state"], [IconName, string]> = {
  open: ["issue-opened", "Opened"],
  done: ["issue-closed", "Solved"],
  closed: ["skip", "Closed"],
};

/** Issues of the project with much the same title. Nothing until there are any, also when they can't be read. */
export function SimilarCard({ issue, now, onDuplicate }: { issue: IssueView; now: number; onDuplicate: (number: number) => void }) {
  const theme = useTheme();
  const [known] = useState(knownNow);
  const { id, owner, repo } = issue;
  const [items, setItems] = useState<SimilarIssue[]>(() => known.similar.get(id)?.value ?? []);
  useEffect(() => {
    if (known.similar.get(id)) return;
    let stopped = false;
    const asked = Date.now();
    prSource.getSimilar(id).then(
      (found) => {
        known.similar.set(id, found, asked);
        if (!stopped) setItems(found);
      },
      () => undefined,
    );
    return () => {
      stopped = true;
    };
  }, [known, id]);
  if (items.length === 0) return null;

  const open = ({ number, title }: SimilarIssue) => {
    const pending = pendingId({ owner, repo }, number);
    const page = known.ids.get(pending) ?? pending;
    known.glimpses.set(page, { owner, repo, number, title }, 0);
    go({ pathname: "/issue/[id]", params: { id: page } });
  };
  return (
    <Card>
      <Text accessibilityRole="header" style={[text.strong, { color: theme.text }]}>
        Looks similar
      </Text>
      {items.map((item) => {
        const [icon, label] = LOOK[item.state] ?? LOOK.closed;
        const when = `${label} ${timeAgo(item.at, now)}`;
        return (
          <View key={item.number} style={[styles.item, { borderColor: theme.border }]}>
            <Pressable accessibilityRole="button" accessibilityLabel={`#${item.number}, ${item.title}. ${when}`} onPress={() => open(item)} style={styles.row}>
              <Icon name={icon} size={18} color={item.state === "open" ? theme.success : theme.muted} />
              <View style={styles.grow}>
                <Text numberOfLines={2} style={[text.small, styles.title, { color: theme.text }]}>
                  {item.title}
                </Text>
                <Text style={[text.small, { color: theme.muted }]}>
                  #{item.number} · {when}
                </Text>
              </View>
              <Icon name="chevron-right" color={theme.muted} />
            </Pressable>
            {/* The later one is the duplicate. */}
            {issue.canTriage && issue.open && item.number < issue.number && (
              <View style={styles.action}>
                <TextButton icon="comment" label={`Write that it is a duplicate of #${item.number}`} onPress={() => onDuplicate(item.number)} />
              </View>
            )}
          </View>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  item: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48 },
  grow: { flex: 1 },
  title: { fontWeight: "600" },
  action: { paddingLeft: 28, minHeight: 36, justifyContent: "center" },
});
