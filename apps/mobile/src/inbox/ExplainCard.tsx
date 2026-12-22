import * as Crypto from "expo-crypto";
import { router } from "expo-router";
import { useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { Card, Icon, openLink, text, TextButton } from "../ui";
import { EXPLAIN, isActive, plainText, runLabel } from "./logic";
import { prSource } from "./source";
import type { PrDetail, RunView } from "./types";

interface Props {
  pr: PrDetail;
  /** The last thing asked about this PR. */
  question: RunView | null;
  onStarted: (run: RunView) => void;
  onAsk: () => void;
}

/** For someone else's pull request: Claude explains it before the user reviews it. */
export function ExplainCard({ pr, question, onStarted, onAsk }: Props) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept until a run starts, so a retry after a lost answer can't start Claude twice.
  const key = useRef("");

  const { home, setup } = pr;
  const asked = question && question.state !== "discarded" ? question : null;
  const older = asked?.readSha !== undefined && asked.readSha !== pr.headSha;

  const start = async () => {
    key.current ||= Crypto.randomUUID();
    setBusy(true);
    setError(null);
    try {
      const run = await prSource.startRun(pr.id, EXPLAIN, key.current, { mode: "ask" });
      key.current = "";
      onStarted(run);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    }
    setBusy(false);
  };
  const confirm = () =>
    Alert.alert("Explain this pull request?", `Claude reads it in ${home?.owner}/${home?.repo}, on your account. Anyone who can see that repository can read the answer in the run's log.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Explain", onPress: () => void start() },
    ]);
  const openSetup = () => router.push({ pathname: "/setup/[id]", params: { id: pr.id } });

  return (
    <Card>
      <View style={styles.row}>
        <Icon name="sparkle-fill" size={18} color={theme.accent} />
        <Text accessibilityRole="header" style={[text.strong, styles.grow, { color: theme.text }]}>
          Before you review
        </Text>
      </View>
      {error && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error}
        </Text>
      )}
      {asked && (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push({ pathname: "/run/[id]", params: { id: asked.id, branch: pr.head.branch } })}
          style={[styles.answer, { backgroundColor: theme.raised }]}
        >
          <View style={styles.row}>
            <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.text, fontWeight: "600" }]}>
              {asked.instruction.split("\n")[0]}
            </Text>
            <Icon name="chevron-right" color={theme.muted} />
          </View>
          <Text numberOfLines={4} style={[text.small, { color: theme.muted }]}>
            {asked.answer ? plainText(asked.answer) : runLabel(asked)}
          </Text>
          {asked.answer && older && <Text style={[text.small, { color: theme.warning, fontWeight: "600" }]}>There are newer commits since this answer.</Text>}
        </Pressable>
      )}
      {!asked && (
        <Text style={[text.small, { color: theme.muted }]}>
          Claude tells you what this change does, where to look first and what could go wrong. It only reads, and the decision stays yours.
        </Text>
      )}
      {!home ? (
        <>
          <Text style={[text.small, { color: theme.text }]}>
            Claude reads in your own copy of the project, and you don&apos;t have one yet. Fork it, then pull down here to refresh.
          </Text>
          <TextButton link icon="repo-forked" label={`Fork ${pr.owner}/${pr.repo}`} onPress={() => openLink(`https://github.com/${pr.owner}/${pr.repo}/fork`)} />
        </>
      ) : !setup.ready || setup.outdated ? (
        <Button kind="quiet" icon="tools" label={setup.ready ? "Update the Claude workflow" : "Set up Claude"} onPress={openSetup} />
      ) : asked && isActive(asked.state) ? null : (
        <View style={styles.row}>
          {(!asked || older || asked.state === "failed") && <Button icon="sparkle-fill" label={asked ? "Again" : "Explain"} fill busy={busy} onPress={confirm} />}
          <Button kind="quiet" icon="comment-discussion" label="Ask" fill disabled={busy} onPress={onAsk} />
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
  answer: { borderRadius: 12, padding: 12, gap: 6 },
});
