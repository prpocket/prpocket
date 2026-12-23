import { type ReactNode, useRef, useState } from "react";
import { Alert, StyleSheet, Text, TextInput, View } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { openLink, text, TextButton } from "../ui";
import type { Reaction } from "./edit";
import { readable } from "./logic";
import { type Conversation, shortName } from "./review";
import { SavedReplies } from "./SavedReplies";
import { Sheet } from "./Sheet";
import type { PrSummary, PrThread } from "./types";

/** What a conversation needs to be answered from the app. */
export interface Talk {
  pr: Pick<PrSummary, "id" | "owner" | "repo" | "number">;
  /** Unposted replies by conversation, kept by the screen. */
  replies: Readonly<Record<string, string>>;
  onReply: (conversation: string, body: string) => void;
  /** Conversations with something on its way to GitHub. */
  pending: ReadonlySet<string>;
  /** Both show at once. `url` is where to go when GitHub refuses. */
  onResolve: (thread: string, resolved: boolean, url: string) => void;
  onSend: (conversation: string, thread: string, words: string, url: string) => void;
  login: string | null;
  /** PRPocket isn't installed there, so GitHub refuses whatever is sent from here. */
  outside: boolean;
  /** Starts a comment that quotes this one. */
  onQuote: (comment: PrThread) => void;
  onEdit: (comment: PrThread) => void;
  onDelete: (comment: PrThread) => void;
  onReact: (comment: string, content: Reaction) => void;
  /** The user's reactions to a comment since the page was opened. */
  given: (comment: string) => ReadonlySet<Reaction>;
}

/** Under a conversation: reply to it, and mark it as settled where GitHub lets the user. */
export function ConversationActions({ conversation, talk, children }: { conversation: Conversation; talk: Talk; children: ReactNode }) {
  const theme = useTheme();
  const [replying, setReplying] = useState(false);
  const { pr } = talk;
  const { id, path, thread, resolved, canReply, canResolve, comments } = conversation;
  const url = comments[comments.length - 1].url;
  const draft = talk.replies[id] ?? "";

  // One thing at a time, so that they arrive in the order they were meant.
  const waiting = thread !== undefined && talk.pending.has(thread);
  const confirm = () => {
    const place = `${pr.owner}/${pr.repo} #${pr.number}`;
    Alert.alert(
      resolved ? "Open this conversation again?" : "Resolve this conversation?",
      resolved ? `Everyone will see on ${place} that it still needs something.` : `Everyone will see on ${place} that it is settled. You can open it again.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: resolved ? "Open again" : "Resolve", onPress: () => thread && talk.onResolve(thread, !resolved, url) },
      ],
    );
  };

  return (
    <>
      <View style={styles.row}>
        {children}
        {waiting ? null : thread && canReply && !talk.outside ? (
          <TextButton label={draft.trim() ? "Continue your reply" : "Reply"} icon="reply" onPress={() => setReplying(true)} />
        ) : !path && !talk.outside ? (
          <TextButton label="Quote reply" icon="reply" onPress={() => talk.onQuote(comments[comments.length - 1])} />
        ) : (
          <TextButton link label="Reply on GitHub" icon="reply" color={theme.muted} onPress={() => openLink(url)} />
        )}
        {!waiting && thread && canResolve && !talk.outside && <TextButton label={resolved ? "Open again" : "Resolve"} icon={resolved ? "issue-reopened" : "check-circle"} onPress={confirm} />}
      </View>
      {replying && thread && (
        <ConversationReply
          conversation={conversation}
          pr={pr}
          body={draft}
          onBody={(body) => talk.onReply(id, body)}
          onClose={() => setReplying(false)}
          onSend={(words) => {
            talk.onReply(id, "");
            setReplying(false);
            talk.onSend(id, thread, words, url);
          }}
        />
      )}
    </>
  );
}

interface ReplyProps {
  conversation: Conversation;
  pr: Talk["pr"];
  body: string;
  onBody: (body: string) => void;
  onClose: () => void;
  onSend: (words: string) => void;
}

function ConversationReply({ conversation, pr, body, onBody, onClose, onSend }: ReplyProps) {
  const theme = useTheme();
  const { path, line, comments } = conversation;
  const last = comments[comments.length - 1];
  const words = body.trim();
  // A double tap can open the question twice, and both can be answered with yes.
  const sending = useRef(false);

  const send = () => {
    if (sending.current) return;
    sending.current = true;
    onSend(words);
  };
  const confirm = () =>
    Alert.alert("Post this reply?", `Everyone can read it on ${pr.owner}/${pr.repo} #${pr.number}. It is posted as you.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Post", onPress: send },
    ]);

  return (
    <Sheet title="Your reply" close="Close" onClose={onClose}>
      <Text style={[text.small, { color: theme.muted }]}>
        {path}
        {line ? `:${line}` : ""}
      </Text>
      <Text numberOfLines={6} style={[text.small, { color: theme.muted }]}>
        {shortName(last.author)}: {readable(last.body) || "(no readable text)"}
      </Text>
      <TextInput
        accessibilityLabel="Your reply"
        autoFocus
        multiline
        scrollEnabled={false}
        placeholder={`Answer ${shortName(last.author)}`}
        placeholderTextColor={theme.muted}
        value={body}
        onChangeText={onBody}
        style={[styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]}
      />
      <SavedReplies body={body} onBody={onBody} disabled={false} />
      <Button label="Post reply" disabled={!words} onPress={confirm} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: 16, rowGap: 8 },
  input: { minHeight: 110, fontSize: 17, lineHeight: 24, textAlignVertical: "top", padding: 14, borderWidth: 1, borderRadius: 22 },
});
