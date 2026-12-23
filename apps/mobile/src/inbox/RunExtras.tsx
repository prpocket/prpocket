import { Alert, Pressable, Share, StyleSheet, Text, View } from "react-native";

import { useAgent } from "../agent";
import { go } from "../go";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { Icon, text, TextButton } from "../ui";
import { setGone } from "./gone";
import { isOver, shareText, whereOf } from "./history";
import { prSource } from "./source";
import type { RunView } from "./types";

/** What the run is about, for someone who didn't come from there. */
export function RunAboutLink({ run }: { run: Pick<RunView, "about" | "prId" | "branch"> }) {
  const theme = useTheme();
  const { about, prId } = run;
  if (!about || !prId) return null;
  const { kind } = about;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Open ${whereOf(run)}${about.title ? `, ${about.title}` : ""}`}
      onPress={() => go(kind === "issue" ? { pathname: "/issue/[id]", params: { id: prId } } : { pathname: "/pr/[id]", params: { id: prId } })}
      style={styles.about}
    >
      <Icon name={kind === "issue" ? "issue-opened" : "git-pull-request"} size={18} color={theme.accent} />
      <View style={styles.grow}>
        {about.title && (
          <Text numberOfLines={2} style={[text.strong, { color: theme.text }]}>
            {about.title}
          </Text>
        )}
        <Text numberOfLines={1} style={[text.small, { color: theme.muted }]}>
          {whereOf(run)}
        </Text>
      </View>
      <Icon name="chevron-right" color={theme.muted} />
    </Pressable>
  );
}

/** What can be done with a run besides pushing it: repeat it, share what Claude said, or delete it. */
export function RunExtras({ run, onAgain, onDeleted }: { run: RunView; onAgain: () => void; onDeleted: () => void }) {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const shared = shareText(run);
  const over = isOver(run.state);
  // An older backend doesn't say what a run was about, and then it isn't known where to repeat it.
  const canRepeat = run.prId !== undefined && run.about !== undefined && (run.state === "failed" || run.state === "discarded");

  // Gone at once, and back when the server refuses.
  const remove = () => {
    setGone(run.id, true);
    onDeleted();
    prSource.deleteRun(run.id).catch((e: unknown) => {
      setGone(run.id, false);
      Alert.alert("Could not delete it", `${e instanceof Error ? e.message : "Something went wrong."} It is back in your history.`);
    });
  };
  const confirmRemove = () =>
    Alert.alert("Delete this from your history?", `PRPocket forgets what you asked and what ${ai} said. Nothing changes on GitHub, where the run's log stays. This can't be undone.`, [
      { text: "Keep", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: remove },
    ]);

  return (
    <>
      {canRepeat && <Button icon="sync" label="Run again" onPress={onAgain} />}
      {(shared || over) && (
        <View style={styles.row}>
          {/* A cancelled share is not an error. */}
          {shared && <TextButton icon="share" label="Share" onPress={() => void Share.share({ message: shared }).catch(() => undefined)} />}
          <View style={styles.grow} />
          {over && <TextButton icon="trash" color={theme.danger} label="Delete" onPress={confirmRemove} />}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  about: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44, paddingHorizontal: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingHorizontal: 4 },
  grow: { flex: 1 },
});
