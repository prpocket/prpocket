import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Linking, StyleSheet, Text, View } from "react-native";

import { useAgent } from "../agent";
import { LoadNote } from "../inbox/LoadNote";
import { useTheme } from "../theme";
import { Card, text, Toggle } from "../ui";
import { shownChoices } from "./logic";
import { pushIsOn, pushIsOnNow, pushProblem, turnPushOff, turnPushOn } from "./push";
import { useChoices } from "./useChoices";

/** The switch for notifications in Settings. */
export function PushCard() {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const [on, setOn] = useState(pushIsOnNow);
  /** Where the switch is going while the server is told, which can take some seconds. */
  const [going, setGoing] = useState<boolean | null>(null);
  const busy = going !== null;
  const problem = pushProblem();
  const { choices, isSaving, problem: unread, load, change: choose } = useChoices(on);
  useFocusEffect(
    useCallback(() => {
      void pushIsOn().then(setOn, () => undefined);
    }, []),
  );

  const change = async (next: boolean) => {
    setGoing(next);
    try {
      if (!next) {
        await turnPushOff();
      } else {
        const result = await turnPushOn();
        if (result === "denied") {
          Alert.alert("Notifications are blocked", "Allow them in your phone's settings, then try again.", [
            { text: "Not now", style: "cancel" },
            { text: "Open settings", onPress: () => void Linking.openSettings() },
          ]);
        } else if (result === "failed") Alert.alert("The test notification failed", "Notifications are on, but the first one could not be sent. Turn them off and on to try again.");
      }
    } catch (e) {
      Alert.alert(next ? "Could not turn notifications on" : "Could not turn notifications off", e instanceof Error ? e.message : "Something went wrong.");
    }
    setOn(await pushIsOn().catch(() => false));
    setGoing(null);
  };

  return (
    <Card>
      <View style={styles.row}>
        <Text style={[text.strong, styles.grow, { color: theme.text }]}>Notify me</Text>
        {busy && <ActivityIndicator color={theme.accent} accessibilityLabel={going ? "Turning on" : "Turning off"} />}
        <Toggle label="Notify me" value={going ?? on} onValueChange={(next) => void change(next)} disabled={busy || (problem !== null && !on)} />
      </View>
      <Text style={[text.small, { color: theme.muted }]}>
        {problem ?? (on && choices ? "News can take a few minutes to arrive. These choices count for all your phones. What you turn off still appears in your inbox." : `When ${ai} finishes, a maintainer writes, a review is requested, a check fails, or your pull request has a conflict or is approved. It can take a few minutes.`)}
      </Text>
      {on && <LoadNote problem={unread && `Could not load your choices. ${unread}`} now={0} onRetry={() => void load()} />}
      {on && choices && (
        <View style={[styles.choices, { borderColor: theme.border }]}>
          <Text style={[text.small, { color: theme.muted }]}>Tell me when</Text>
          {shownChoices(choices).map(({ kind, label, on: wanted }) => (
            <View key={kind} style={styles.row}>
              <Text style={[text.body, styles.grow, { color: theme.text }]}>{label}</Text>
              <Toggle label={`Tell me when: ${label}`} value={wanted} onValueChange={(next) => void choose(kind, next)} disabled={isSaving(kind)} />
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  grow: { flex: 1 },
  choices: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 4 },
});
