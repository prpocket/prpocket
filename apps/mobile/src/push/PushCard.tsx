import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, Linking, StyleSheet, Switch, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Card, text } from "../ui";
import { pushIsOn, pushProblem, turnPushOff, turnPushOn } from "./push";

/** The switch for notifications in Settings. */
export function PushCard() {
  const theme = useTheme();
  const [on, setOn] = useState(false);
  /** Where the switch is going while the server is told, which can take some seconds. */
  const [going, setGoing] = useState<boolean | null>(null);
  const busy = going !== null;
  const problem = pushProblem();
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
        <Switch accessibilityLabel="Notify me" value={going ?? on} onValueChange={(next) => void change(next)} disabled={busy || (problem !== null && !on)} trackColor={{ true: theme.accent }} />
      </View>
      <Text style={[text.small, { color: theme.muted }]}>
        {problem ?? "When Claude finishes, a maintainer writes, a review is requested, a check fails, or your pull request has a conflict or is approved. It can take a few minutes."}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  grow: { flex: 1 },
});
