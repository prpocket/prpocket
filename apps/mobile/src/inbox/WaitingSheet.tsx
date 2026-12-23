import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { Card, openLink, SectionTitle, text, TextButton } from "../ui";
import { countOf } from "./board";
import { DiffFile } from "./Diff";
import { ApiError } from "./http";
import { explain, runNames, startQuestion, type WaitingChecks } from "./manage";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import type { ProjectRef } from "./types";

/** With more files than this, all start closed, so the sheet opens quickly. */
const HANDFUL = 10;

interface Props {
  item: ProjectRef & { number: number; url: string };
  onClose: () => void;
  onStarted: () => void;
}

/** Shows what checks that wait for approval would run, and starts them for exactly that commit. */
export function WaitingSheet({ item, onClose, onStarted }: Props) {
  const theme = useTheme();
  const { signOut } = useAuth();
  const { owner, repo, number } = item;
  const [waiting, setWaiting] = useState<WaitingChecks | null>(null);
  const [error, setError] = useState<{ message: string; moved: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [seenOnGitHub, setSeenOnGitHub] = useState(false);

  const failed = useCallback(
    (e: unknown, writing: boolean) => {
      const code = e instanceof ApiError ? e.code : "";
      if (code === "unauthenticated") void signOut();
      setError({ message: explain(e, writing), moved: code === "branch_moved" });
    },
    [signOut],
  );
  const load = useCallback(
    () =>
      prSource.getWaiting({ owner, repo }, number).then(
        (next) => {
          setWaiting(next);
          setSeenOnGitHub(false);
          setError(null);
        },
        (e) => failed(e, false),
      ),
    [owner, repo, number, failed],
  );
  useEffect(() => void load(), [load]);

  const reload = () => {
    setWaiting(null);
    setError(null);
    void load();
  };
  const start = async ({ headSha, runs }: WaitingChecks) => {
    setBusy(true);
    setError(null);
    try {
      await prSource.startWaiting({ owner, repo }, number, headSha, runs.map((r) => r.id));
      onStarted();
    } catch (e) {
      failed(e, true);
      setBusy(false);
    }
  };
  const confirm = (what: WaitingChecks) => {
    const { title, message, action } = startQuestion(what, item);
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel" },
      { text: action, onPress: () => void start(what) },
    ]);
  };

  return (
    // Stays open while sending, so the answer is never missed.
    <Sheet title="Waiting checks" onClose={() => !busy && onClose()}>
      {error && (
        <>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error.message}
          </Text>
          {(!waiting || error.moved) && <Button label={error.moved ? "Read the new version" : "Try again"} onPress={reload} />}
          <Button kind="quiet" icon="mark-github" label="Open on GitHub" onPress={() => openLink(item.url)} />
        </>
      )}
      {!waiting && !error && <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading the checks" />}
      {waiting?.runs.length === 0 && (
        <>
          <Text style={[text.body, { color: theme.text }]}>Nothing here waits for approval that PRPocket can start. If a check still does, start it on GitHub.</Text>
          {!error && <Button kind="quiet" icon="mark-github" label="Open on GitHub" onPress={() => openLink(item.url)} />}
        </>
      )}
      {waiting && waiting.runs.length > 0 && (
        <>
          <View style={[styles.notice, { backgroundColor: theme.notice }]}>
            <Text style={[text.body, { color: theme.onNotice }]}>
              Starting these checks runs {waiting.author}&apos;s code on the project&apos;s machines, so first make sure it does nothing harmful.
            </Text>
          </View>
          <Card>
            <Text style={[text.strong, { color: theme.text }]}>{countOf(waiting.runs.length, "check")} would run</Text>
            <Text style={[text.small, { color: theme.muted }]}>{runNames(waiting.runs)}</Text>
            <Text style={[text.small, { color: theme.muted }]}>For commit {waiting.headSha.slice(0, 7)} only.</Text>
          </Card>

          <SectionTitle count={waiting.files.length}>Changes to workflows and build files</SectionTitle>
          {waiting.files.length === 0 && (
            <Text style={[text.small, { color: theme.muted }]}>{waiting.truncated ? "None among the files GitHub listed." : "None. The project's own workflows and build files stay as they are."}</Text>
          )}
          {waiting.files.map((file) => (
            <DiffFile key={file.path} file={file} wrap closed={waiting.files.length > HANDFUL} />
          ))}
          {waiting.others > 0 && (
            <Text style={[text.small, { color: theme.muted }]}>
              It also changes {countOf(waiting.others, "other file")}. Checks usually run the project&apos;s code and tests, so read {waiting.others === 1 ? "it" : "those"} too.
            </Text>
          )}
          <TextButton
            link
            icon="link-external"
            label="Read the whole change on GitHub"
            onPress={() => {
              setSeenOnGitHub(true);
              openLink(waiting.url);
            }}
          />

          {!waiting.canApprove ? (
            <Text style={[text.body, { color: theme.muted }]}>Only people who can write to the project can start these checks.</Text>
          ) : (
            <>
              {waiting.truncated && !seenOnGitHub && <Text style={[text.small, { color: theme.warning }]}>Some of it can&apos;t be shown here. Open the whole change on GitHub before you start the checks.</Text>}
              <Button icon="play" label={`Start ${countOf(waiting.runs.length, "check")}`} busy={busy} disabled={(waiting.truncated && !seenOnGitHub) || error?.moved === true} onPress={() => confirm(waiting)} />
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  notice: { borderRadius: 22, padding: 14 },
});
