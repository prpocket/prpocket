import { useRef, useState } from "react";
import { Alert, Share, StyleSheet, Text, TextInput } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { openLink, text, TextButton } from "../ui";
import { MAX_COMMENT } from "./edit";
import { ApiError } from "./http";
import { explain, type Item } from "./manage";
import { SavedReplies } from "./SavedReplies";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import { useInstalled } from "./useInstalled";

interface Props {
  item: Item & { title: string; url: string };
  /** The comment to rewrite. Missing for a new one. */
  comment?: string;
  /** Kept by the screen, so closing this doesn't lose it. */
  body: string;
  onBody: (body: string) => void;
  onClose: () => void;
  /** Posts a new comment. The page shows it, and says when GitHub refuses. */
  onSend: (words: string) => void;
  /** A comment was rewritten. */
  onDone: () => void;
}

/** Writes a comment as the user, or rewrites one of theirs. Where GitHub doesn't take it from here, the words can be carried over. */
export function CommentSheet({ item, comment, body, onBody, onClose, onSend, onDone }: Props) {
  const theme = useTheme();
  const { signOut } = useAuth();
  const { owner, repo, number, url } = item;
  const outside = useInstalled(owner, true) === false;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A double tap can open the question twice, and both can be answered with yes.
  const sending = useRef(false);
  const words = body.trim();
  const over = words.length - MAX_COMMENT;

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    if (!comment) return onSend(words);
    setBusy(true);
    setError(null);
    try {
      await prSource.editComment({ owner, repo }, number, comment, words);
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      setError(explain(e, true));
      setBusy(false);
      sending.current = false;
    }
  };
  const confirm = () =>
    Alert.alert(comment ? "Save this comment?" : "Post this comment?", `Everyone can read it on ${owner}/${repo} #${number}. ${comment ? "GitHub marks it as edited." : "It is posted as you."}`, [
      { text: "Cancel", style: "cancel" },
      { text: comment ? "Save" : "Post", onPress: () => void send() },
    ]);
  const share = () => void Share.share({ message: words }).catch(() => undefined);

  return (
    // Stays open while sending, so the answer is never missed.
    <Sheet title={comment ? "Edit your comment" : `Comment on #${number}`} close={comment ? "Cancel" : "Close"} onClose={() => !busy && onClose()}>
      <Text style={[text.small, { color: theme.muted }]}>{item.title}</Text>
      {error && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error}
        </Text>
      )}
      <TextInput
        accessibilityLabel="Your comment"
        autoFocus
        multiline
        scrollEnabled={false}
        editable={!busy}
        placeholder="Write a comment"
        placeholderTextColor={theme.muted}
        value={body}
        onChangeText={onBody}
        style={[styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]}
      />
      {over > 0 && <Text style={[text.small, { color: theme.danger }]}>Too long by {over} characters.</Text>}
      <SavedReplies body={body} onBody={onBody} disabled={busy} />
      {outside ? (
        <>
          <Text style={[text.small, { color: theme.muted }]}>
            {owner} hasn&apos;t added PRPocket, so GitHub takes comments only on its own page. Copy your words, then paste them there.
          </Text>
          <Button icon="copy" label="Copy or share my words" disabled={!words} onPress={share} />
          <Button kind="quiet" icon="mark-github" label={`Open #${number} on GitHub`} onPress={() => openLink(url)} />
        </>
      ) : (
        <>
          <Button label={comment ? "Save comment" : "Post comment"} busy={busy} disabled={!words || over > 0} onPress={confirm} />
          {error && words !== "" && <TextButton icon="share" label="Copy or share my words" onPress={share} />}
          {error && <Button kind="quiet" icon="mark-github" label="Open on GitHub" onPress={() => openLink(url)} />}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 140, fontSize: 17, lineHeight: 24, textAlignVertical: "top", padding: 14, borderWidth: 1, borderRadius: 22 },
});
