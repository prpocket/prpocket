import { useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { Card, Icon, text } from "../ui";
import { prSource } from "./source";
import type { PrDetail } from "./types";

/** One tap for the commonest fix: take in the project's latest code, which runs the checks again. */
export function UpdateBranch({ pr, onUpdated }: { pr: PrDetail; onUpdated: () => Promise<void> }) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const behind = pr.behindBy ?? 0;

  const update = async () => {
    setBusy(true);
    setError(null);
    try {
      await prSource.updateBranch(pr.id);
      await onUpdated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  const ask = () =>
    Alert.alert("Update this branch?", `This merges the latest ${pr.baseBranch} into ${pr.head.branch} as you. Maintainers will see the new commit.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Update", onPress: () => void update() },
    ]);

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
