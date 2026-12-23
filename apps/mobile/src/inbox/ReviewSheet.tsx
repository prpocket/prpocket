import { useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { Icon, type IconName, openLink, text, TextButton } from "../ui";
import { ApiError } from "./http";
import { approvalWarnings, confirmReview, needsText, REVIEW_ACTION } from "./review";
import { SavedReplies } from "./SavedReplies";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import type { PrDetail, PrFiles, ReviewEvent } from "./types";

export interface Draft {
  event: ReviewEvent | null;
  body: string;
}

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
  const { event } = draft;
  const body = draft.body.trim();
  const missing = event !== null && needsText(event) && !body;
  const moved = error?.code === "branch_moved";

  const post = async (chosen: ReviewEvent) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      onPosted(chosen, (await prSource.submitReview(pr.id, chosen, body, files.headSha)).url);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : "unknown";
      if (code === "unauthenticated") void signOut();
      setError({ code, message: e instanceof Error ? e.message : "Something went wrong." });
      setBusy(false);
      sending.current = false;
    }
  };
  const confirm = (chosen: ReviewEvent) => {
    const { title, message } = confirmReview(chosen, pr, files);
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel" },
      { text: REVIEW_ACTION[chosen].label, onPress: () => void post(chosen) },
    ]);
  };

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
          {(error.code === "setup_incomplete" || error.code === "network") && (
            <Button kind="quiet" icon="mark-github" label="Open on GitHub" onPress={() => openLink(pr.url)} />
          )}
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
      {missing && <Text style={[text.small, { color: theme.muted }]}>Write a few words first. GitHub needs text for this.</Text>}
      <Button
        label={event ? REVIEW_ACTION[event].label : "Choose one above"}
        busy={busy}
        disabled={event === null || missing || moved}
        onPress={() => event && confirm(event)}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  notice: { borderRadius: 14, padding: 14, gap: 8 },
  warning: { flexDirection: "row", alignItems: "center" },
  choices: { gap: 8 },
  choice: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 14, padding: 12, minHeight: 60 },
  box: { borderWidth: 1, borderRadius: 18, padding: 14 },
  input: { minHeight: 120, fontSize: 17, lineHeight: 24, textAlignVertical: "top", padding: 0 },
});
