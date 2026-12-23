import { useRef, useState } from "react";
import { Alert, Pressable, Share, StyleSheet, Text, TextInput, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { Icon, type IconName, openLink, SectionTitle, text, TextButton } from "../ui";
import { asText, type Draft, type DraftComment, draftText, isUnsent, putComment } from "./draft";
import { ApiError } from "./http";
import { CodeLine, LineEditor } from "./LineComment";
import { insertReply } from "./replies";
import { approvalWarnings, confirmReview, needsText, REVIEW_ACTION } from "./review";
import { SavedReplies } from "./SavedReplies";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import type { PrDetail, PrFiles, ReviewEvent } from "./types";

interface Props {
  pr: PrDetail;
  /** What the user read. The review is refused if the PR has moved on since. */
  files: PrFiles;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  onClose: () => void;
  /** The PR has newer commits: load them, and keep the draft. */
  onReload: () => void;
  onPosted: (event: ReviewEvent, url: string) => void;
}

const CHOICES: { event: ReviewEvent; icon: IconName; detail: string }[] = [
  { event: "approve", icon: "check-circle", detail: "The change is ready to merge." },
  { event: "request_changes", icon: "file-diff", detail: "Something has to change first." },
  { event: "comment", icon: "comment", detail: "Feedback, without a decision." },
];

export function ReviewSheet({ pr, files, draft, onDraft, onClose, onReload, onPosted }: Props) {
  const theme = useTheme();
  const { signOut } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  // A double tap can open the question twice, and both can be answered with yes.
  const sending = useRef(false);
  /** The comment on a line that is open, with the words as they are being changed. */
  const [editing, setEditing] = useState<{ comment: DraftComment; body: string } | null>(null);
  const { event, comments } = draft;
  const body = draft.body.trim();
  const missing = event !== null && needsText(event, comments.length) && !body;
  const lost = comments.some((c) => c.lost);
  const moved = error?.code === "branch_moved";

  const post = async (chosen: ReviewEvent) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      const onLines = comments.map(({ path, line, side, body: words }) => ({ path, line, side, body: words }));
      onPosted(chosen, (await prSource.submitReview(pr.id, chosen, body, files.headSha, onLines)).url);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "unknown";
      if (code === "unauthenticated") void signOut();
      setError({ code, message: e instanceof Error ? e.message : "Something went wrong." });
      setBusy(false);
      sending.current = false;
    }
  };
  const confirm = (chosen: ReviewEvent) => {
    const { title, message } = confirmReview(chosen, pr, files, comments.length);
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel" },
      { text: REVIEW_ACTION[chosen].label, onPress: () => void post(chosen) },
    ]);
  };

  if (editing) {
    const keep = (words: string) => {
      onDraft({ ...draft, comments: putComment(comments, { ...editing.comment, body: words }) });
      setEditing(null);
    };
    return (
      <Sheet title="Comment on a line" close="Back" onClose={() => keep(editing.body)}>
        <LineEditor
          comment={editing.comment}
          body={editing.body}
          onBody={(words) => setEditing({ ...editing, body: words })}
          onDone={() => keep(editing.body)}
          onRemove={() => keep("")}
        />
      </Sheet>
    );
  }

  return (
    // Stays open while sending, so the answer is never missed.
    <Sheet title="Your review" onClose={() => !busy && onClose()}>
      <Text style={[text.small, { color: theme.muted }]}>
        {pr.owner}/{pr.repo} #{pr.number}: {pr.title}
      </Text>
      {moved && (
        <View accessibilityRole="alert" style={[styles.notice, { backgroundColor: theme.notice }]}>
          <Text style={[text.small, { color: theme.onNotice }]}>
            New commits arrived after you opened the changes, so nothing was posted. Read the new version first. Your text is kept.
          </Text>
          <TextButton label="Load the new changes" icon="sync" color={theme.onNotice} onPress={onReload} />
        </View>
      )}
      {error && !moved && (
        <>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error.message}
            {error.code === "network" && " The review may have been posted all the same. Look on GitHub before sending it again."}
          </Text>
          <Button kind="quiet" icon="mark-github" label="Open on GitHub" onPress={() => openLink(pr.url)} />
          {isUnsent(draft) && <TextButton icon="share" label="Copy or share my text" onPress={() => void Share.share({ message: draftText(draft) })} />}
        </>
      )}

      <View accessibilityRole="radiogroup" style={styles.choices}>
        {CHOICES.map((choice) => {
          const on = choice.event === event;
          return (
            <Pressable
              key={choice.event}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled: busy }}
              accessibilityLabel={`${REVIEW_ACTION[choice.event].label}. ${choice.detail}`}
              disabled={busy}
              onPress={() => onDraft({ ...draft, event: choice.event })}
              style={[styles.choice, { backgroundColor: theme.card, borderColor: on ? theme.accent : theme.border }]}
            >
              <Icon name={choice.icon} size={20} color={on ? theme.accent : theme.muted} />
              <View style={styles.grow}>
                <Text style={[text.strong, { color: theme.text }]}>{REVIEW_ACTION[choice.event].label}</Text>
                <Text style={[text.small, { color: theme.muted }]}>{choice.detail}</Text>
              </View>
              {on && <Icon name="check" size={20} color={theme.accent} />}
            </Pressable>
          );
        })}
      </View>
      {event === "approve" &&
        approvalWarnings(files).map((warning) => (
          <View key={warning} style={[styles.notice, styles.warning, { backgroundColor: theme.notice }]}>
            <Icon name="alert" color={theme.onNotice} />
            <Text style={[text.small, styles.grow, { color: theme.onNotice }]}>{warning}</Text>
          </View>
        ))}

      <View style={[styles.box, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <TextInput
          accessibilityLabel="Review text"
          multiline
          scrollEnabled={false}
          editable={!busy}
          placeholder={event === "approve" ? "Add a note (optional)" : "What should the author know?"}
          placeholderTextColor={theme.muted}
          value={draft.body}
          onChangeText={(value) => onDraft({ ...draft, body: value })}
          style={[styles.input, { color: theme.text }]}
        />
      </View>
      <SavedReplies body={draft.body} onBody={(value) => onDraft({ ...draft, body: value })} disabled={busy} />
      {comments.length > 0 && <SectionTitle count={comments.length}>On lines</SectionTitle>}
      {comments.map((comment, i) =>
        comment.lost ? (
          <View key={i} style={[styles.onLine, { backgroundColor: theme.notice, borderColor: theme.border }]}>
            <Text style={[text.small, { color: theme.onNotice }]}>New commits changed this line, so the comment has no place anymore.</Text>
            <CodeLine comment={comment} lines={2} />
            <Text style={[text.small, { color: theme.onNotice }]}>{comment.body.trim()}</Text>
            <View style={styles.actions}>
              <TextButton
                label="Move to your review text"
                color={theme.onNotice}
                disabled={busy}
                onPress={() => onDraft({ ...draft, body: insertReply(draft.body, asText(comment)), comments: comments.filter((c) => c !== comment) })}
              />
              <TextButton icon="trash" label="Remove" color={theme.onNotice} disabled={busy} onPress={() => onDraft({ ...draft, comments: comments.filter((c) => c !== comment) })} />
            </View>
          </View>
        ) : (
          <Pressable
            key={i}
            accessibilityRole="button"
            accessibilityLabel={`Your comment on ${comment.path} line ${comment.line}: ${comment.body.trim()}`}
            accessibilityHint="Opens it to change or remove it"
            disabled={busy}
            onPress={() => setEditing({ comment, body: comment.body })}
            style={({ pressed }) => [styles.onLine, { backgroundColor: theme.card, borderColor: theme.border, opacity: pressed ? 0.6 : 1 }]}
          >
            <CodeLine comment={comment} lines={1} />
            <Text numberOfLines={4} style={[text.small, { color: theme.text }]}>
              {comment.body.trim()}
            </Text>
          </Pressable>
        ),
      )}
      {missing && <Text style={[text.small, { color: theme.muted }]}>Write a few words first. GitHub needs text for this.</Text>}
      {lost && <Text style={[text.small, { color: theme.muted }]}>Move or remove the comments that lost their line first.</Text>}
      <Button
        label={event ? REVIEW_ACTION[event].label : "Choose one above"}
        busy={busy}
        disabled={event === null || missing || lost || moved}
        onPress={() => event && confirm(event)}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  notice: { borderRadius: 22, padding: 14, gap: 8 },
  warning: { flexDirection: "row", alignItems: "center" },
  choices: { gap: 8 },
  choice: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 20, padding: 12, minHeight: 60 },
  onLine: { gap: 6, borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 12 },
  actions: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  box: { borderWidth: 1, borderRadius: 22, padding: 14 },
  input: { minHeight: 120, fontSize: 17, lineHeight: 24, textAlignVertical: "top", padding: 0 },
});
