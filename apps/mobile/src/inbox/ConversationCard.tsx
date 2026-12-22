import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { MONO, useTheme } from "../theme";
import { Avatar, Card, Icon, openLink, text, TextButton } from "../ui";
import { plainText, timeAgo } from "./logic";
import { type Conversation, shortName } from "./review";
import { LongText } from "./LongText";
import type { PrThread } from "./types";

/** The first and the last two say what it is about and where it stands. */
const ALWAYS_SHOWN = 3;

interface Props {
  conversation: Conversation;
  now: number;
  onAsk?: () => void;
  /** Set while the user is picking conversations. */
  pick?: { on: boolean; toggle: () => void };
}

export function ConversationCard({ conversation, now, onAsk, pick }: Props) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const { path, line, comments, resolved, outdated } = conversation;
  const hidden = expanded ? 0 : Math.max(0, comments.length - ALWAYS_SHOWN);
  const state = [resolved && "Resolved", outdated && "Outdated"].filter(Boolean).join(" · ");
  const last = comments[comments.length - 1];

  const card = (
    <Card style={pick?.on ? { borderColor: theme.accent, borderWidth: 1.5 } : undefined}>
      {pick && (
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: pick.on }}
          accessibilityLabel={`Comment from ${shortName(comments[0].author)}${path ? ` on ${path}` : ""}`}
          onPress={pick.toggle}
          style={[styles.row, styles.pick]}
        >
          <Icon name={pick.on ? "check-circle-fill" : "circle"} size={22} color={pick.on ? theme.accent : theme.muted} />
          <Text style={[text.small, { color: pick.on ? theme.accent : theme.muted, fontWeight: "600" }]}>{pick.on ? "Selected" : "Select"}</Text>
        </Pressable>
      )}
      {path && (
        <Text style={[styles.path, { color: theme.muted, backgroundColor: theme.raised }]}>
          {path}
          {line ? `:${line}` : ""}
        </Text>
      )}
      {state !== "" && (
        <View style={styles.row}>
          <Icon name={resolved ? "check-circle" : "history"} size={14} color={theme.muted} />
          <Text style={[text.small, { color: theme.muted }]}>{state}</Text>
        </View>
      )}
      <Comment thread={comments[0]} now={now} selectable={!pick} />
      {hidden > 0 && <TextButton label={`Show ${hidden} more ${hidden === 1 ? "reply" : "replies"}`} onPress={() => setExpanded(true)} />}
      {comments.slice(1 + hidden).map((c) => (
        <View key={c.id} style={[styles.reply, { borderColor: theme.border }]}>
          <Comment thread={c} now={now} selectable={!pick} />
        </View>
      ))}
      {!pick && (
        <View style={[styles.row, styles.spread]}>
          {onAsk ? <TextButton label="Ask Claude" icon="sparkle-fill" onPress={onAsk} /> : <View />}
          <TextButton link label="Reply on GitHub" icon="reply" color={theme.muted} onPress={() => openLink(last.url)} />
        </View>
      )}
    </Card>
  );
  // The checkbox is what screen readers use; everyone else can tap anywhere on the card.
  return pick ? (
    <Pressable accessible={false} onPress={pick.toggle}>
      {card}
    </Pressable>
  ) : (
    card
  );
}

function Comment({ thread, now, selectable }: { thread: PrThread; now: number; selectable: boolean }) {
  const theme = useTheme();
  return (
    <>
      <View style={styles.row}>
        <Avatar login={thread.author || "ghost"} size={30} />
        <Text numberOfLines={1} style={[text.strong, styles.grow, { color: theme.text }]}>
          {shortName(thread.author)}
          {thread.isBot && <Text style={{ color: theme.muted, fontWeight: "400" }}> bot</Text>}
        </Text>
        <Text style={[text.small, { color: theme.muted }]}>{timeAgo(thread.at, now)}</Text>
      </View>
      <LongText selectable={selectable} value={plainText(thread.body) || "(no readable text)"} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  pick: { minHeight: 44, marginVertical: -6 },
  spread: { justifyContent: "space-between" },
  grow: { flex: 1 },
  path: { fontFamily: MONO, fontSize: 13, lineHeight: 18, alignSelf: "flex-start", borderRadius: 6, overflow: "hidden", paddingHorizontal: 8, paddingVertical: 3 },
  reply: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 10 },
});
