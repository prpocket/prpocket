import { useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { Card, Icon, text } from "../ui";
import { ApiError } from "./http";
import { historyWarning, isActive } from "./logic";
import { prSource } from "./source";
import type { PrDetail } from "./types";
import { showHidden } from "./visible";

/** For projects that accept only one commit per pull request. */
export function SquashBranch({ pr, onDone }: { pr: PrDetail; onDone: () => Promise<void> | void }) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // GitHub can take a moment to show the new commit, so the old one isn't offered again.
  const [replaced, setReplaced] = useState<string | null>(null);
  const offer = pr.oneCommit;
  if (!offer || replaced === pr.headSha || (pr.latestRun && isActive(pr.latestRun.state))) return null;

  const squash = async () => {
    setBusy(true);
    setError(null);
    try {
      await prSource.squash(pr.id, pr.headSha);
      setReplaced(pr.headSha);
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      if (e instanceof ApiError && e.code === "branch_moved") await onDone();
    } finally {
      setBusy(false);
    }
  };
  const ask = () =>
    Alert.alert(`Combine ${offer.commits} commits into one?`, `The files stay the same. ${historyWarning(pr.head.branch)}`, [
      { text: "Cancel", style: "cancel" },
      { text: "Replace history", style: "destructive", onPress: () => void squash() },
    ]);

  return (
    <Card>
      <View style={styles.row}>
        <Icon name="git-commit" size={18} color={theme.accent} />
        <Text style={[text.strong, styles.grow, { color: theme.text }]}>{offer.commits} commits in this pull request</Text>
      </View>
      <Text style={[text.small, { color: theme.muted }]}>
        {offer.wanted ? "This project asks for one commit per pull request." : "You can combine them into one. The files stay the same."}
      </Text>
      <CommitMessage value={offer.message} />
      {error && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error}
        </Text>
      )}
      <Button icon="git-commit" label="Combine into one commit" kind={offer.wanted ? "primary" : "quiet"} busy={busy} onPress={ask} />
    </Card>
  );
}

/** What the combined commit will say. */
export function CommitMessage({ value }: { value: string }) {
  const theme = useTheme();
  return (
    <View style={[styles.quote, { backgroundColor: theme.raised }]}>
      <Text style={[text.small, { color: theme.muted, fontWeight: "600" }]}>Commit message</Text>
      <Text selectable style={[text.small, { color: theme.text }]}>
        {showHidden(value)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
  quote: { borderRadius: 12, padding: 12, gap: 3 },
});
