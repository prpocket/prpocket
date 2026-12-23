import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";

import { Button } from "../Button";
import { MONO, useTheme } from "../theme";
import { text, TextButton } from "../ui";
import { type DraftComment, hasSuggestion, MAX_LINE_COMMENT, suggest } from "./draft";
import { SavedReplies } from "./SavedReplies";
import { Sheet } from "./Sheet";

interface EditorProps {
  comment: DraftComment;
  body: string;
  onBody: (body: string) => void;
  onDone: () => void;
  /** Missing while the comment is new. */
  onRemove?: () => void;
}

/** The line, and what the user says about it. Nothing is sent from here. */
export function LineEditor({ comment, body, onBody, onDone, onRemove }: EditorProps) {
  const theme = useTheme();
  const over = body.trim().length - MAX_LINE_COMMENT;
  return (
    <>
      <CodeLine comment={comment} />
      {over > 0 && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          Too long by {over} characters.
        </Text>
      )}
      <TextInput
        accessibilityLabel="Your comment on this line"
        autoFocus
        multiline
        scrollEnabled={false}
        placeholder="What about this line?"
        placeholderTextColor={theme.muted}
        value={body}
        onChangeText={onBody}
        style={[styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]}
      />
      {hasSuggestion(body) ? (
        <Text style={[text.small, { color: theme.muted }]}>Change the line between the ``` marks. The author can accept it on GitHub with one tap.</Text>
      ) : (
        comment.side === "RIGHT" && <TextButton icon="file-diff" label="Suggest a change" onPress={() => onBody(suggest(body, comment.code))} />
      )}
      <SavedReplies body={body} onBody={onBody} disabled={false} />
      <Text style={[text.small, { color: theme.muted }]}>Only you see this until you post your review.</Text>
      <Button label={onRemove ? "Save" : "Add to your review"} disabled={!body.trim() || over > 0} onPress={onDone} />
      {onRemove && (
        <View style={styles.remove}>
          <TextButton icon="trash" label="Remove this comment" color={theme.danger} onPress={onRemove} />
        </View>
      )}
    </>
  );
}

/** Where a comment is, with the code of that line. */
export function CodeLine({ comment, lines }: { comment: DraftComment; lines?: number }) {
  const { diff, muted } = useTheme();
  const removed = comment.side === "LEFT";
  return (
    <>
      <Text style={[styles.path, { color: muted }]}>
        {comment.path}:{comment.line}
        {removed ? " (removed)" : ""}
      </Text>
      <Text
        selectable={lines === undefined}
        numberOfLines={lines ?? 8}
        style={[styles.code, removed ? { backgroundColor: diff.del, color: diff.delText } : { backgroundColor: diff.hunk, color: diff.hunkText }]}
      >
        {comment.code || " "}
      </Text>
    </>
  );
}

interface SheetProps {
  /** With the words it has so far. */
  comment: DraftComment;
  /** Called however the sheet is closed, so nothing written is lost. */
  onClose: (body: string) => void;
}

export function LineSheet({ comment, onClose }: SheetProps) {
  const [body, setBody] = useState(comment.body);
  return (
    <Sheet title="Comment on a line" close="Close" onClose={() => onClose(body)}>
      <LineEditor comment={comment} body={body} onBody={setBody} onDone={() => onClose(body)} onRemove={comment.body ? () => onClose("") : undefined} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 110, fontSize: 17, lineHeight: 24, textAlignVertical: "top", padding: 14, borderWidth: 1, borderRadius: 22 },
  path: { fontFamily: MONO, fontSize: 13, lineHeight: 18 },
  code: { fontFamily: MONO, fontSize: 13, lineHeight: 20, borderRadius: 14, overflow: "hidden", paddingHorizontal: 10, paddingVertical: 8 },
  remove: { alignItems: "center", paddingTop: 8 },
});
