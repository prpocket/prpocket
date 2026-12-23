import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Share, StyleSheet, Text, TextInput } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { openLink, SectionTitle, text, TextButton } from "../ui";
import { type ItemText, sameText } from "./edit";
import { ApiError } from "./http";
import { explain, type Item } from "./manage";
import { Sheet } from "./Sheet";
import { prSource } from "./source";

interface Props {
  item: Item & { url: string };
  /** What the page has of it, to start with. Null when that isn't the whole text. */
  start: ItemText | null;
  onClose: () => void;
  onSaved: (now: ItemText) => void;
}

/** Changes the title and description. Reads them again meanwhile: the page may be old, or only have the start of a long one. */
export function TextSheet({ item, start, onClose, onSaved }: Props) {
  const theme = useTheme();
  const { signOut } = useAuth();
  const { owner, repo, number } = item;
  const [was, setWas] = useState<ItemText | null>(start);
  const [now, setNow] = useState<ItemText | null>(start);
  /** What is in the fields without the user having typed. */
  const untouched = useRef<ItemText | null>(start);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);

  const failed = useCallback(
    (e: unknown, writing: boolean) => {
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      setError(explain(e, writing));
    },
    [signOut],
  );
  const load = useCallback(
    () =>
      prSource.getText({ owner, repo }, number).then(
        (found) => {
          const before = untouched.current;
          // Never changes words under the user's fingers. If someone else changed them, saving is refused and says so.
          if ((start && !before) || (before && sameText(before, found))) return;
          untouched.current = found;
          setWas(found);
          setNow(found);
          setError(null);
        },
        // With a start there is something to work on, and saving looks again.
        (e) => !start && failed(e, false),
      ),
    [owner, repo, number, start, failed],
  );
  useEffect(() => void load(), [load]);
  const type = (next: ItemText) => {
    untouched.current = null;
    setNow(next);
  };

  const changed = was !== null && now !== null && (was.title !== now.title || was.body !== now.body);
  const save = async () => {
    if (!was || !now || sending.current) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    try {
      onSaved(await prSource.setText({ owner, repo }, number, now, was));
    } catch (e) {
      failed(e, true);
      setBusy(false);
      sending.current = false;
    }
  };
  const confirm = () =>
    Alert.alert(`Save the text of #${number}?`, `Everyone can see it in ${owner}/${repo}. GitHub keeps the earlier description.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Save", onPress: () => void save() },
    ]);
  const close = () => {
    if (busy) return;
    if (!changed) return onClose();
    Alert.alert("Leave without saving?", "What you changed here is lost.", [
      { text: "Keep writing", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: onClose },
    ]);
  };

  const field = [styles.field, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }];
  return (
    <Sheet title={`Edit #${number}`} onClose={close}>
      {error && (
        <>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error}
          </Text>
          {!was && <Button label="Try again" onPress={() => void load()} />}
          {now && changed && <TextButton icon="share" label="Copy or share my text" onPress={() => void Share.share({ message: `${now.title}\n\n${now.body}` }).catch(() => undefined)} />}
          <Button kind="quiet" icon="mark-github" label="Open on GitHub" onPress={() => openLink(item.url)} />
        </>
      )}
      {!now && !error && <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading the text" />}
      {now && (
        <>
          <SectionTitle>Title</SectionTitle>
          <TextInput accessibilityLabel="Title" multiline scrollEnabled={false} editable={!busy} value={now.title} onChangeText={(title) => type({ ...now, title: title.replace(/\n/g, " ") })} style={field} />
          <SectionTitle>Description</SectionTitle>
          <TextInput accessibilityLabel="Description" multiline scrollEnabled={false} editable={!busy} value={now.body} onChangeText={(body) => type({ ...now, body })} style={[field, styles.body]} />
          <Button label="Save" busy={busy} disabled={!changed || !now.title.trim()} onPress={confirm} />
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  field: { fontSize: 17, lineHeight: 24, textAlignVertical: "top", padding: 14, borderWidth: 1, borderRadius: 22 },
  body: { minHeight: 200, fontSize: 16 },
});
