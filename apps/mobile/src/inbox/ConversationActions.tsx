import { type ReactNode, useRef, useState } from "react";
import { ActivityIndicator, Alert, Share, StyleSheet, Text, TextInput, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { openLink, text, TextButton } from "../ui";
import { ApiError } from "./http";
import { plainText } from "./logic";
import { type Conversation, shortName } from "./review";
import { SavedReplies } from "./SavedReplies";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import type { PrSummary } from "./types";

/** What a conversation needs to be answered from the app. */
export interface Talk {
  pr: Pick<PrSummary, "id" | "owner" | "repo" | "number">;
  /** Unposted replies by conversation, kept by the screen. */
  replies: Readonly<Record<string, string>>;
  onReply: (conversation: string, body: string) => void;
  /** Loads the pull request again. */
  onChanged: () => Promise<void>;
}

/** Under a conversation: reply to it, and mark it as settled where GitHub lets the user. */
export function ConversationActions({ conversation, talk, children }: { conversation: Conversation; talk: Talk; children: ReactNode }) {
  const theme = useTheme();
  const { signOut } = useAuth();
  const [replying, setReplying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { pr, onChanged } = talk;
  const { id, thread, resolved, canReply, canResolve, comments } = conversation;
  const url = comments[comments.length - 1].url;
  const draft = talk.replies[id] ?? "";

  const change = async (to: boolean) => {
    if (!thread) return;
    setBusy(true);
    setError(null);
    try {
      await prSource.setResolved(pr.id, thread, to);
      await onChanged();
    } catch (e) {
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      setError(e instanceof Error ? e.message : "Something went wrong.");
    }
    setBusy(false);
  };
  const confirm = () => {
    const place = `${pr.owner}/${pr.repo} #${pr.number}`;
    Alert.alert(
      resolved ? "Open this conversation again?" : "Resolve this conversation?",
      resolved ? `Everyone will see on ${place} that it still needs something.` : `Everyone will see on ${place} that it is settled. You can open it again.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: resolved ? "Open again" : "Resolve", onPress: () => void change(!resolved) },
      ],
    );
  };

  return (
    <>
      <View style={styles.row}>
        {children}
        {thread && canReply ? (
          <TextButton label={draft.trim() ? "Continue your reply" : "Reply"} icon="reply" onPress={() => setReplying(true)} />
        ) : (
          <TextButton link label="Reply on GitHub" icon="reply" color={theme.muted} onPress={() => openLink(url)} />
        )}
        {busy ? (
          <ActivityIndicator color={theme.accent} accessibilityLabel="Changing the conversation" />
        ) : (
          thread && canResolve && <TextButton label={resolved ? "Open again" : "Resolve"} icon={resolved ? "issue-reopened" : "check-circle"} onPress={confirm} />
        )}
      </View>
      {error && (
        <>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error}
          </Text>
          <TextButton link label="Open it on GitHub" icon="link-external" onPress={() => openLink(url)} />
        </>
      )}
      {replying && thread && (
        <ConversationReply
          conversation={conversation}
          thread={thread}
          pr={pr}
          url={url}
          body={draft}
          onBody={(body) => talk.onReply(id, body)}
          onClose={() => setReplying(false)}
          onPosted={() => {
            talk.onReply(id, "");
            setReplying(false);
            void onChanged();
          }}
        />
      )}
    </>
  );
}

interface ReplyProps {
  conversation: Conversation;
  thread: string;
  pr: Talk["pr"];
  /** The last comment on GitHub. */
  url: string;
  body: string;
  onBody: (body: string) => void;
  onClose: () => void;
  onPosted: () => void;
}

function ConversationReply({ conversation, thread, pr, url, body, onBody, onClose, onPosted }: ReplyProps) {
  const theme = useTheme();
  const { signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { path, line, comments } = conversation;
  const last = comments[comments.length - 1];
  const words = body.trim();
  // A double tap can open the question twice, and both can be answered with yes.
  const sending = useRef(false);

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      await prSource.replyTo(pr.id, thread, words);
      onPosted();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "unknown";
      if (code === "unauthenticated") void signOut();
      const message = e instanceof Error ? e.message : "Something went wrong.";
      setError(code === "network" ? `${message} Your reply may have been posted all the same, so look on GitHub before you send it again.` : message);
      setBusy(false);
      sending.current = false;
    }
  };
  const confirm = () =>
    Alert.alert("Post this reply?", `Everyone can read it on ${pr.owner}/${pr.repo} #${pr.number}. It is posted as you.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Post", onPress: () => void send() },
    ]);

  return (
    // Stays open while sending, so the answer is never missed.
    <Sheet title="Your reply" close="Close" onClose={() => !busy && onClose()}>
      <Text style={[text.small, { color: theme.muted }]}>
        {path}
        {line ? `:${line}` : ""}
      </Text>
      <Text numberOfLines={6} style={[text.small, { color: theme.muted }]}>
        {shortName(last.author)}: {plainText(last.body) || "(no readable text)"}
      </Text>
      {error && (
        <>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error}
          </Text>
          <Button kind="quiet" icon="mark-github" label="Open on GitHub" onPress={() => openLink(url)} />
          <TextButton icon="share" label="Copy or share my text" onPress={() => void Share.share({ message: words })} />
        </>
      )}
      <TextInput
        accessibilityLabel="Your reply"
        autoFocus
        multiline
        scrollEnabled={false}
        editable={!busy}
        placeholder={`Answer ${shortName(last.author)}`}
        placeholderTextColor={theme.muted}
        value={body}
        onChangeText={onBody}
        style={[styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]}
      />
      <SavedReplies body={body} onBody={onBody} disabled={busy} />
      <Button label="Post reply" busy={busy} disabled={!words} onPress={confirm} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", columnGap: 16, rowGap: 8 },
  input: { minHeight: 110, fontSize: 17, lineHeight: 24, textAlignVertical: "top", padding: 14, borderWidth: 1, borderRadius: 22 },
});
