import * as Crypto from "expo-crypto";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { ASK_CONFLICT, askAboutChecks, isActive, RUN_LABEL } from "./logic";
import { prSource } from "./source";
import type { PrDetail, RunDiff, RunView } from "./types";

const POLL_MS = 8_000;

interface Props {
  pr: PrDetail;
  text: string;
  onChangeText: (text: string) => void;
  /** After a push, the PR itself has changed. */
  onPushed: () => void;
}

/** Type an instruction, follow the run, read the diff, push it. Nothing reaches the PR before the push. */
export function AskClaude({ pr, text, onChangeText, onPushed }: Props) {
  const theme = useTheme();
  const [run, setRun] = useState<RunView | null>(pr.latestRun ?? null);
  const [diff, setDiff] = useState<RunDiff | null>(null);
  const [seenOnGitHub, setSeenOnGitHub] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept for the same text, so a retry after a lost answer can't start Claude twice.
  const request = useRef({ text: "", key: "" });

  const attempt = useCallback(async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }, []);

  const runId = run?.id;
  const waiting = run !== null && isActive(run.state) && run.state !== "staged";
  useEffect(() => {
    if (!runId || !waiting) return;
    let stopped = false;
    const check = () =>
      prSource.getRun(runId).then(
        (next) => !stopped && setRun(next),
        // A missed check is retried by the next one.
        () => undefined,
      );
    void check();
    const timer = setInterval(check, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [runId, waiting]);

  const send = () => {
    const instruction = text.trim();
    if (request.current.text !== instruction) request.current = { text: instruction, key: Crypto.randomUUID() };
    void attempt(async () => {
      setRun(await prSource.startRun(pr.id, instruction, request.current.key));
      setDiff(null);
      setSeenOnGitHub(false);
      request.current = { text: "", key: "" };
      onChangeText("");
    });
  };

  const push = (shown: RunDiff) =>
    Alert.alert("Push to this pull request?", `Claude's change goes to ${pr.head.branch} as you. Maintainers will see it.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Push",
        onPress: () =>
          void attempt(async () => {
            setRun(await prSource.confirmRun(run!.id, shown.stagedSha));
            setDiff(null);
            onPushed();
          }),
      },
    ]);

  const discard = () =>
    Alert.alert("Discard this run?", "Your pull request stays as it is.", [
      { text: "Keep", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () =>
          void attempt(async () => {
            setRun(await prSource.discardRun(run!.id));
            setDiff(null);
          }),
      },
    ]);

  const muted = [styles.small, { color: theme.muted }];
  const link = [styles.small, { color: theme.accent }];
  const problems = pr.setup.checks.filter((c) => c.status === "missing");
  const failing = pr.checks.some((c) => c.state === "failed");

  return (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.accent }]}>
      <Text accessibilityRole="header" style={[styles.heading, { color: theme.text }]}>
        Ask Claude
      </Text>

      {run && (
        <View style={styles.run}>
          <Text accessibilityLiveRegion="polite" style={[styles.body, { color: theme.text }]}>
            {RUN_LABEL[run.state] ?? run.state}
          </Text>
          <Text style={muted} numberOfLines={3}>
            {run.instruction}
          </Text>
          {run.reason && <Text style={[styles.small, { color: theme.danger }]}>{run.reason}</Text>}
          {run.logUrl?.startsWith("https://github.com/") && (
            <Pressable accessibilityRole="link" hitSlop={10} onPress={() => void Linking.openURL(run.logUrl!)}>
              <Text style={link}>View the run on GitHub</Text>
            </Pressable>
          )}
        </View>
      )}

      {run?.state === "staged" && !diff && (
        <Button label="Review the change" busy={busy} onPress={() => void attempt(async () => setDiff(await prSource.getDiff(run.id)))} />
      )}
      {run?.state === "staged" && diff && (
        <>
          <Diff diff={diff} />
          {diff.truncated && (
            <>
              <Text style={[styles.small, { color: theme.danger }]}>
                Not everything fits here. Read the full change on GitHub before pushing.
              </Text>
              <Button
                label="Open the full change"
                onPress={() => {
                  setSeenOnGitHub(true);
                  void Linking.openURL(diff.compareUrl);
                }}
              />
            </>
          )}
          <Button label="Push to the PR" busy={busy} disabled={diff.truncated && !seenOnGitHub} onPress={() => push(diff)} />
        </>
      )}
      {run && isActive(run.state) && (
        <Pressable accessibilityRole="button" hitSlop={10} disabled={busy} onPress={discard}>
          <Text style={[styles.small, { color: theme.danger }]}>Discard this run</Text>
        </Pressable>
      )}

      {error && (
        <Text accessibilityRole="alert" style={[styles.small, { color: theme.danger }]}>
          {error}
        </Text>
      )}

      {!(run && isActive(run.state)) &&
        (problems.length > 0 ? (
          <>
            <Text style={[styles.body, { color: theme.text }]}>
              Set up Claude in {pr.head.owner}/{pr.head.repo} first:
            </Text>
            {problems.map((c) => (
              <Text key={c.id} style={muted}>
                • {c.message}
              </Text>
            ))}
          </>
        ) : (
          <>
            <TextInput
              accessibilityLabel="What should Claude do?"
              multiline
              maxLength={8000}
              placeholder="What should Claude change? It can't see the comments, so paste or tap what matters."
              placeholderTextColor={theme.muted}
              value={text}
              onChangeText={onChangeText}
              style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]}
            />
            <View style={styles.chips}>
              {failing && <Chip label="Fix failing CI" onPress={() => onChangeText(askAboutChecks(pr.checks))} />}
              {pr.badges.includes("conflict") && <Chip label="Resolve conflict" onPress={() => onChangeText(ASK_CONFLICT)} />}
            </View>
            <Button label="Send to Claude" busy={busy} disabled={!text.trim()} onPress={send} />
            <Text style={muted}>
              Runs in {pr.head.owner}/{pr.head.repo} with your Claude account. You review the change before it reaches the PR.
            </Text>
          </>
        ))}
    </View>
  );
}

function Chip({ label, onPress }: { label: string; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.chip, { borderColor: theme.accent }]}>
      <Text style={[styles.small, { color: theme.accent }]}>{label}</Text>
    </Pressable>
  );
}

function Diff({ diff }: { diff: RunDiff }) {
  const theme = useTheme();
  const color = (line: string) =>
    line.startsWith("+") ? theme.badge.approved : line.startsWith("-") ? theme.badge.ci_failing : null;
  return (
    <>
      {diff.files.map((file) => (
        <View key={file.path} style={[styles.file, { borderColor: theme.border }]}>
          <Text style={[styles.small, { color: theme.text, fontWeight: "600" }]}>{file.path}</Text>
          <Text style={[styles.small, { color: theme.muted }]}>
            +{file.additions} −{file.deletions}
          </Text>
          {file.path.startsWith(".github/workflows/") && (
            <Text style={[styles.small, { color: theme.danger }]}>This changes what runs automatically in the repository.</Text>
          )}
          {file.patch === undefined ? (
            <Text style={[styles.small, { color: theme.muted }]}>Not shown here.</Text>
          ) : (
            <ScrollView horizontal>
              <View>
                {file.patch.split("\n").map((line, i) => (
                  <Text
                    key={i}
                    style={[styles.code, { color: color(line)?.text ?? theme.text, backgroundColor: color(line)?.background }]}
                  >
                    {line || " "}
                  </Text>
                ))}
              </View>
            </ScrollView>
          )}
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 12 },
  heading: { fontSize: 18, fontWeight: "700" },
  run: { gap: 6 },
  input: { minHeight: 96, maxHeight: 260, borderWidth: 1, borderRadius: 10, padding: 12, fontSize: 16, textAlignVertical: "top" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
  file: { borderWidth: 1, borderRadius: 8, padding: 10, gap: 6 },
  code: { fontFamily: "Menlo", fontSize: 12, lineHeight: 17 },
  body: { fontSize: 16 },
  small: { fontSize: 14 },
});
