import { router, Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "../../Button";
import { DiffFile } from "../../inbox/Diff";
import { isActive, mergeNote, plainText, RUN_LABEL } from "../../inbox/logic";
import { prSource } from "../../inbox/source";
import { Stages } from "../../inbox/Stages";
import type { RunDiff, RunView } from "../../inbox/types";
import { useElapsed, useRun } from "../../inbox/useRun";
import { useTheme } from "../../theme";
import { Card, Icon, openLink, text, TextButton } from "../../ui";

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** One Claude run: what was asked, what changed, and the decision to push it. */
export default function RunScreen() {
  const { id, branch } = useLocalSearchParams<{ id: string; branch?: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [run, setRun] = useState<RunView | null>(null);
  const [diff, setDiff] = useState<RunDiff | null>(null);
  const [wrap, setWrap] = useState(true);
  const [seenOnGitHub, setSeenOnGitHub] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useRun(run, setRun);

  const load = useCallback(() => prSource.getRun(id).then(setRun, (e) => setError(message(e))), [id]);
  useEffect(() => {
    void load();
  }, [load]);

  const staged = run?.state === "staged";
  const loadDiff = useCallback(
    () =>
      prSource.getDiff(id).then(
        (next) => {
          setDiff(next);
          setSeenOnGitHub(false);
          setError(null);
        },
        (e) => setError(message(e)),
      ),
    [id],
  );
  useEffect(() => {
    if (staged) void loadDiff();
  }, [staged, loadDiff]);

  const working = run !== null && isActive(run.state) && !staged;
  const elapsed = useElapsed(run?.createdAt, working);

  const act = async (work: () => Promise<RunView>, then?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      setRun(await work());
      then?.();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  const push = (shown: RunDiff) =>
    Alert.alert("Push to the pull request?", `This goes to ${branch ?? "the PR branch"} as you. Maintainers will see it.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Push", onPress: () => void act(() => prSource.confirmRun(id, shown.stagedSha)) },
    ]);
  const discard = () =>
    Alert.alert("Discard this run?", "Your pull request stays as it is.", [
      { text: "Keep", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => void act(() => prSource.discardRun(id), () => router.back()) },
    ]);

  const total = (key: "additions" | "deletions") => diff?.files.reduce((sum, f) => sum + f[key], 0) ?? 0;
  const mustRead = diff?.truncated === true && !seenOnGitHub;

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: staged ? "Changes" : "Claude run" }} />
      <ScrollView contentContainerStyle={styles.content}>
        {error && (
          <Card>
            <Text accessibilityRole="alert" style={[text.body, { color: theme.danger }]}>
              {error}
            </Text>
            <TextButton label="Try again" icon="sync" onPress={() => void (staged ? loadDiff() : load())} />
          </Card>
        )}
        {!run && !error && <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading run" />}

        {run && (
          <Card>
            <View style={styles.row}>
              {working ? (
                <ActivityIndicator color={theme.accent} />
              ) : (
                <Icon
                  name={run.state === "failed" ? "alert" : run.state === "discarded" ? "trash" : "check-circle-fill"}
                  size={20}
                  color={run.state === "failed" ? theme.warning : run.state === "discarded" ? theme.muted : theme.success}
                />
              )}
              <Text accessibilityLiveRegion="polite" style={[text.strong, styles.grow, { color: theme.text }]}>
                {RUN_LABEL[run.state] ?? run.state}
              </Text>
              {working && <Text style={[text.small, styles.numbers, { color: theme.muted }]}>{elapsed}</Text>}
            </View>
            {run.stages && (working || run.state === "failed") && <Stages stages={run.stages} />}
            {run.reason && (
              <Text selectable style={[text.body, { color: theme.text }]}>
                {plainText(run.reason)}
              </Text>
            )}
            {run.logUrl && run.reason?.includes("CLAUDE_CODE_OAUTH_TOKEN") && (
              <TextButton link label="Replace the token" icon="key" onPress={() => openLink(`${run.logUrl!.split("/actions/")[0]}/settings/secrets/actions`)} />
            )}
            <Instruction value={run.instruction} />
            {run.logUrl && <TextButton link label="Run log on GitHub" icon="link-external" onPress={() => openLink(run.logUrl!)} />}
          </Card>
        )}

        {staged && !diff && !error && <ActivityIndicator color={theme.accent} accessibilityLabel="Loading changes" />}
        {staged && diff && (
          <>
            <View style={[styles.row, styles.summary]}>
              <Text style={[text.strong, styles.grow, { color: theme.text }]}>
                {diff.files.length} {diff.files.length === 1 ? "file" : "files"} {diff.merge ? "to check" : "changed"}{"  "}
                <Text style={{ color: theme.success }}>+{total("additions")}</Text> <Text style={{ color: theme.danger }}>−{total("deletions")}</Text>
              </Text>
              <TextButton label={wrap ? "Scroll lines" : "Wrap lines"} onPress={() => setWrap(!wrap)} />
            </View>
            {diff.merge && (
              <Card>
                <Text style={[text.body, { color: theme.text }]}>{mergeNote(diff.merge, diff.files.length)}</Text>
                <TextButton link label="See everything on GitHub" icon="link-external" onPress={() => openLink(diff.compareUrl)} />
              </Card>
            )}
            {diff.truncated && (
              <View style={[styles.notice, { backgroundColor: theme.notice }]}>
                <Text style={[text.small, { color: theme.onNotice }]}>Not everything fits here. Read the full change on GitHub before pushing.</Text>
                <TextButton
                  link
                  label="Open the full change"
                  icon="link-external"
                  color={theme.onNotice}
                  onPress={() => {
                    setSeenOnGitHub(true);
                    openLink(diff.compareUrl);
                  }}
                />
              </View>
            )}
            {diff.files.map((file) => (
              <DiffFile key={file.path} file={file} wrap={wrap} />
            ))}
          </>
        )}
      </ScrollView>

      {run && isActive(run.state) && (
        <View style={[styles.dock, { backgroundColor: theme.background, borderColor: theme.border, paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Button kind="quiet" icon="trash" label="Discard" fill disabled={busy} onPress={discard} />
          {staged && <Button icon="git-commit" label="Push to PR" fill busy={busy} disabled={!diff || mustRead} onPress={() => push(diff!)} />}
        </View>
      )}
      {run?.state === "confirmed" && (
        <View style={[styles.dock, { backgroundColor: theme.background, borderColor: theme.border, paddingBottom: Math.max(insets.bottom, 12) }]}>
          <Button label="Back to the pull request" fill onPress={() => router.back()} />
        </View>
      )}
    </View>
  );
}

function Instruction({ value }: { value: string }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`You asked: ${value}`}
      accessibilityState={{ expanded: open }}
      onPress={() => setOpen(!open)}
      style={[styles.quote, { backgroundColor: theme.raised }]}
    >
      <Text style={[text.small, { color: theme.muted, fontWeight: "600" }]}>You asked</Text>
      <Text numberOfLines={open ? undefined : 3} style={[text.small, { color: theme.text }]}>
        {value}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 14, gap: 12, paddingBottom: 28 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
  numbers: { fontVariant: ["tabular-nums"] },
  summary: { paddingHorizontal: 4, paddingTop: 4 },
  notice: { borderRadius: 14, padding: 14, gap: 8 },
  quote: { borderRadius: 12, padding: 12, gap: 3 },
  dock: { flexDirection: "row", gap: 10, paddingHorizontal: 14, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
});
