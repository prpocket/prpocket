import { useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";

import { useAgent } from "../agent";
import { prSource } from "../inbox/source";
import type { PrSummary } from "../inbox/types";
import { useTheme } from "../theme";
import { Icon, text, TextButton } from "../ui";

/** Mutes one pull request: no notifications about it, and no news in the inbox except of runs. */
export function MuteRow({ pr, onChanged }: { pr: PrSummary; onChanged: (muted: boolean) => void }) {
  const { name: ai } = useAgent();
  const theme = useTheme();
  /** The user's choice on this page. A page that was still loading can't undo it. */
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);

  const change = async (next: boolean) => {
    const before = chosen;
    setChosen(next);
    setSaving(true);
    try {
      await prSource.setMuted(pr.id, next);
      onChanged(next);
    } catch (e) {
      setChosen(before);
      Alert.alert(next ? "Could not mute it" : "Could not unmute it", e instanceof Error ? e.message : "Something went wrong.");
    }
    setSaving(false);
  };

  // An older backend doesn't say, and there is never news of a pull request that is on neither list.
  if (pr.muted === undefined) return null;
  const muted = chosen ?? pr.muted;
  if (muted) {
    return (
      <View style={styles.row}>
        <Icon name="bell-slash" color={theme.muted} />
        <Text style={[text.small, styles.grow, { color: theme.muted }]}>Muted, except for {ai}&apos;s results</Text>
        <TextButton label="Unmute" disabled={saving} onPress={() => void change(false)} />
      </View>
    );
  }
  return <TextButton icon="bell-slash" label="Mute this pull request" disabled={saving} onPress={() => void change(true)} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 28 },
  grow: { flex: 1 },
});
