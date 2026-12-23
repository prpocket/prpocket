import { useEffect, useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";

import { useAgent } from "../agent";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { Card, Icon, text } from "../ui";
import { isConflict } from "./logic";
import { prSource } from "./source";
import type { PrDetail } from "./types";

/** One tap for the commonest fix: take in the project's latest code, which runs the checks again. */
export function UpdateBranch({ pr, onUpdated }: { pr: PrDetail; onUpdated: () => Promise<void> }) {
  const { id, name: ai } = useAgent();
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The commit the latest code conflicted with. Asking again can't help until the branch moves.
  const [conflictAt, setConflictAt] = useState<string | null>(null);
  const conflict = conflictAt === pr.headSha;
  const behind = pr.behindBy ?? 0;

  // GitHub works out conflicts only once asked, so the first reload may not show it yet.
  useEffect(() => {
    if (!conflict) return;
    const timer = setTimeout(() => void onUpdated(), 5_000);
    return () => clearTimeout(timer);
  }, [conflict, onUpdated]);

  const update = async () => {
    setBusy(true);
    setError(null);
    try {
      await prSource.updateBranch(pr.id);
      await onUpdated();
    } catch (e) {
      if (isConflict(e)) {
        setConflictAt(pr.headSha);
        await onUpdated();
      } else setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  const ask = () =>
    Alert.alert("Update this branch?", `This merges the latest ${pr.baseBranch} into ${pr.head.branch} as you. Maintainers will see the new commit.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Update", onPress: () => void update() },
    ]);

  if (conflict) {
    return (
      <Card>
        <View style={styles.row}>
          <Icon name="alert" size={18} color={theme.warning} />
          <Text accessibilityRole="alert" style={[text.strong, styles.grow, { color: theme.text }]}>
            Conflicts with {pr.baseBranch}
          </Text>
        </View>
        <Text style={[text.small, { color: theme.muted }]}>
          {id === "claude"
            ? "The branch was not changed. Tap Ask Claude below and tell it to merge the project's latest code and resolve the conflicts."
            : `The branch was not changed. ${ai} can't make merges in PRPocket, so resolve the conflicts on GitHub.`}
        </Text>
      </Card>
    );
  }

  return (
    <Card>
      <View style={styles.row}>
        <Icon name="git-merge" size={18} color={theme.accent} />
        <Text style={[text.strong, styles.grow, { color: theme.text }]}>
          {behind} {behind === 1 ? "commit" : "commits"} behind {pr.baseBranch}
        </Text>
      </View>
      <Text style={[text.small, { color: theme.muted }]}>The failing check may already be fixed there. Updating also runs the checks again.</Text>
      {error && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error}
        </Text>
      )}
      <Button icon="sync" label="Update branch" busy={busy} onPress={ask} />
    </Card>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: "row", alignItems: "center", gap: 10 }, grow: { flex: 1 } });
