import { Pressable, StyleSheet, Text, View } from "react-native";

import { AgentScope } from "../agent";
import { type Theme, useTheme } from "../theme";
import { Icon, type IconName, text } from "../ui";
import { BADGE_ICON } from "./Badges";
import { whereOf } from "./history";
import { timeAgo } from "./logic";
import type { Badge, NewsItem } from "./types";

interface Look {
  icon: IconName;
  background: string;
  text: string;
}

/** An unknown kind comes from a newer server, whose words still say what it is. */
function lookOf(kind: string, theme: Theme): Look {
  if (kind === "change_ready") return { icon: "sparkle-fill", background: theme.agentSoft, text: theme.agent };
  if (kind === "answered") return { icon: "comment-discussion", background: theme.agentSoft, text: theme.agent };
  if (kind === "no_change" || kind === "no_answer" || kind === "team_stuck") return { icon: "alert", ...theme.badge.ci_waiting };
  if (kind === "team_plan") return { icon: "tasklist", background: theme.accentSoft, text: theme.accent };
  if (kind === "team_done") return { icon: "people", background: theme.accentSoft, text: theme.accent };
  if (Object.hasOwn(BADGE_ICON, kind)) return { icon: BADGE_ICON[kind as Badge], ...theme.badge[kind as Badge] };
  return { icon: "bell", background: theme.raised, text: theme.muted };
}

interface Props {
  item: NewsItem;
  now: number;
  onOpen: (item: NewsItem) => void;
  onRead: (id: string, read: boolean) => void;
  onDone: (id: string) => void;
}

/** One piece of news, in the colour of what happened or of who did it. */
export const NewsRow = (props: Props) => (
  <AgentScope agent={props.item.agent}>
    <Row {...props} />
  </AgentScope>
);

function Row({ item, now, onOpen, onRead, onDone }: Props) {
  const theme = useTheme();
  const { id, read, about } = item;
  const look = lookOf(item.kind, theme);
  const where = whereOf({ about });
  const when = timeAgo(item.at, now);
  const readLabel = read ? "Mark as unread" : "Mark as read";
  return (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <Pressable
        accessible
        accessibilityRole="button"
        accessibilityLabel={[!read && "Unread", item.text, where, about?.title, when].filter(Boolean).join(", ")}
        accessibilityHint={item.teamId ? "Opens the team" : item.runId ? "Opens what the AI did" : item.open === false ? "Opens the pull request on GitHub" : "Opens the pull request"}
        accessibilityActions={[{ name: "done", label: "Done, clear it" }, { name: "read", label: readLabel }]}
        onAccessibilityAction={({ nativeEvent }) => (nativeEvent.actionName === "done" ? onDone(id) : onRead(id, !read))}
        onPress={() => onOpen(item)}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
      >
        <View style={[styles.icon, { backgroundColor: look.background }]}>
          <Icon name={look.icon} size={18} color={look.text} />
        </View>
        <View style={styles.words}>
          <Text numberOfLines={1} style={[text.small, { color: theme.muted }]}>
            {[where, when].filter(Boolean).join(" · ")}
          </Text>
          <Text numberOfLines={2} style={[styles.what, { color: theme.text, fontWeight: read ? "400" : "700" }]}>
            {item.text}
          </Text>
          {about?.title && (
            <Text numberOfLines={2} style={[text.small, { color: theme.muted }]}>
              {about.title}
            </Text>
          )}
        </View>
      </Pressable>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" accessibilityLabel={readLabel} onPress={() => onRead(id, !read)} style={styles.action}>
          {/* Full while it is unread. */}
          <View style={[styles.dot, read ? { borderWidth: 1.5, borderColor: theme.muted } : { backgroundColor: theme.accent }]} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Done, clear it" onPress={() => onDone(id)} style={styles.action}>
          <Icon name="check" size={18} color={theme.muted} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, overflow: "hidden" },
  main: { flex: 1, flexDirection: "row", gap: 12, paddingVertical: 14, paddingLeft: 14 },
  pressed: { opacity: 0.6 },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center" },
  words: { flex: 1, gap: 3 },
  what: { fontSize: 16, lineHeight: 22 },
  actions: { justifyContent: "space-between", paddingVertical: 4, paddingRight: 4 },
  action: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  dot: { width: 11, height: 11, borderRadius: 6 },
});
