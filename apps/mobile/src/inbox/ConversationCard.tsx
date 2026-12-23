import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useAgent } from "../agent";
import { PersonLink } from "../profile/PersonLink";
import { MONO, useTheme } from "../theme";
import { Avatar, Card, Icon, text, TextButton } from "../ui";
import { ConversationActions, type Talk } from "./ConversationActions";
import { isComment, isOwn, MAX_COMMENT } from "./edit";
import { readable, timeAgo } from "./logic";
import { Reactions } from "./Reactions";
import { type Conversation, shortName } from "./review";
import { LongText } from "./LongText";
import { isSending } from "./soon";
import type { PrThread } from "./types";

/** The first and the last two say what it is about and where it stands. */
const ALWAYS_SHOWN = 3;

interface Props {
  conversation: Conversation;
  now: number;
  talk: Talk;
  onAsk?: () => void;
  /** Set while the user is picking conversations. */
  pick?: { on: boolean; toggle: () => void };
}

export function ConversationCard({ conversation, now, talk, onAsk, pick }: Props) {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const { path, line, comments, resolved, outdated } = conversation;
  const hidden = expanded ? 0 : Math.max(0, comments.length - ALWAYS_SHOWN);
  const state = [resolved && "Resolved", outdated && "Outdated"].filter(Boolean).join(" · ");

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
      <Comment thread={comments[0]} now={now} selectable={!pick} talk={talk} />
      {hidden > 0 && <TextButton label={`Show ${hidden} more ${hidden === 1 ? "reply" : "replies"}`} onPress={() => setExpanded(true)} />}
      {comments.slice(1 + hidden).map((c) => (
        <View key={c.id} style={[styles.reply, { borderColor: theme.border }]}>
          <Comment thread={c} now={now} selectable={!pick} talk={talk} />
        </View>
      ))}
      {!pick && (
        <ConversationActions conversation={conversation} talk={talk}>
          {onAsk && <TextButton label={`Ask ${ai}`} icon="sparkle-fill" onPress={onAsk} />}
        </ConversationActions>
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

function Comment({ thread, now, selectable, talk }: { thread: PrThread; now: number; selectable: boolean; talk: Talk }) {
  const theme = useTheme();
  return (
    <>
      <View style={styles.row}>
        {/* While the user picks conversations, a tap anywhere picks. */}
        <PersonLink login={thread.author} off={thread.isBot || !selectable} style={[styles.row, styles.grow]}>
          <Avatar login={thread.author || "ghost"} size={30} />
          <Text numberOfLines={1} style={[text.strong, styles.grow, { color: theme.text }]}>
            {shortName(thread.author)}
            {thread.isBot && <Text style={{ color: theme.muted, fontWeight: "400" }}> bot</Text>}
          </Text>
        </PersonLink>
        <Text style={[text.small, { color: theme.muted }]}>{isSending(thread) ? "Sending…" : timeAgo(thread.at, now)}</Text>
      </View>
      <LongText selectable={selectable} value={readable(thread.body) || "(no readable text)"} />
      {selectable && isComment(thread) && <Reactions comment={thread} given={talk.given(thread.id)} onReact={talk.outside ? undefined : (content) => talk.onReact(thread.id, content)} />}
      {selectable && !talk.outside && isOwn(thread, talk.login) && (
        <View style={styles.own}>
          {thread.body.length < MAX_COMMENT && <TextButton label="Edit" icon="pencil" color={theme.muted} onPress={() => talk.onEdit(thread)} />}
          <TextButton label="Delete" icon="trash" color={theme.muted} onPress={() => talk.onDelete(thread)} />
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  pick: { minHeight: 44, marginVertical: -6 },
  grow: { flex: 1 },
  own: { flexDirection: "row", gap: 20 },
  path: { fontFamily: MONO, fontSize: 13, lineHeight: 18, alignSelf: "flex-start", borderRadius: 6, overflow: "hidden", paddingHorizontal: 8, paddingVertical: 3 },
  reply: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 10 },
});
