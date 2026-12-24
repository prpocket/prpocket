import { useRef, useState } from "react";
import { Alert, StyleSheet, Text, TextInput, View } from "react-native";

import { useAgent } from "../agent";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { openLink, text, TextButton } from "../ui";
import { setGone } from "./gone";
import { ApiError } from "./http";
import { itemKey } from "./known";
import { insertReply } from "./replies";
import { SavedReplies } from "./SavedReplies";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import type { CloseReason, IssueView } from "./types";

interface Props {
  issue: IssueView;
  /** Kept by the screen, so closing this doesn't lose it. */
  body: string;
  onBody: (body: string) => void;
  onClose: () => void;
  onDone: () => void;
}

/** Answers an issue as the user, and closes it when they are allowed to. */
export function AnswerSheet({ issue, body, onBody, onClose, onDone }: Props) {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const { signOut } = useAuth();
  const [busy, setBusy] = useState<CloseReason | "answer" | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  // A double tap can open the question twice, and both can be answered with yes.
  const sending = useRef(false);
  const words = body.trim();
  const claudes = issue.latestQuestion?.answer;

  const send = async (reason: CloseReason | null) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(reason ?? "answer");
    setError(null);
    let posted = false;
    try {
      if (words) {
        await prSource.answerIssue(issue.id, words);
        posted = true;
        onBody("");
      }
      if (reason) {
        await prSource.closeIssue(issue.id, reason);
        setGone(itemKey(issue, issue.number), true);
      }
      onDone();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "unknown";
      if (code === "unauthenticated") void signOut();
      const message = e instanceof Error ? e.message : "Something went wrong.";
      setError({ code, message: posted ? `Your answer was posted, but the issue is still open. ${message}` : code === "network" ? `${message} It may have been posted all the same, so look on GitHub before you send it again.` : message });
      setBusy(null);
      sending.current = false;
    }
  };
  const confirm = (reason: CloseReason | null) => {
    const action = reason ? (words ? "Answer and close" : "Close") : "Post";
    Alert.alert(
      reason ? `Close issue #${issue.number}?` : "Post this answer?",
      `${words ? `Everyone can read your answer in ${issue.owner}/${issue.repo}.` : "You didn't write an answer. A few words help the person who opened it."}${reason === "not_planned" ? " It is marked as not planned." : ""}`,
      [
        { text: "Cancel", style: "cancel" },
        { text: action, onPress: () => void send(reason) },
      ],
    );
  };

  return (
    // Stays open while sending, so the answer is never missed.
    <Sheet title={`Answer #${issue.number}`} onClose={() => !busy && onClose()}>
      <Text style={[text.small, { color: theme.muted }]}>{issue.title}</Text>
      {error && (
        <>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error.message}
          </Text>
          <Button kind="quiet" icon="mark-github" label="Open on GitHub" onPress={() => openLink(issue.url)} />
        </>
      )}
      <TextInput
        accessibilityLabel="Your answer"
        multiline
        scrollEnabled={false}
        editable={busy === null}
        placeholder={`Answer ${issue.author}`}
        placeholderTextColor={theme.muted}
        value={body}
        onChangeText={onBody}
        style={[styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]}
      />
      {claudes && !body.includes(claudes) && <TextButton icon="sparkle-fill" label={`Start from ${ai}'s answer`} disabled={busy !== null} onPress={() => onBody(insertReply(body, claudes))} />}
      <SavedReplies body={body} onBody={onBody} disabled={busy !== null} />
      <Button label="Post answer" busy={busy === "answer"} disabled={!words || busy !== null} onPress={() => confirm(null)} />
      {issue.canClose && issue.open && (
        <View style={styles.row}>
          <Button kind="quiet" fill label="Close as done" busy={busy === "completed"} disabled={busy !== null} onPress={() => confirm("completed")} />
          <Button kind="quiet" fill label="Not planned" busy={busy === "not_planned"} disabled={busy !== null} onPress={() => confirm("not_planned")} />
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 140, fontSize: 17, lineHeight: 24, textAlignVertical: "top", padding: 14, borderWidth: 1, borderRadius: 22 },
  row: { flexDirection: "row", gap: 10 },
});
