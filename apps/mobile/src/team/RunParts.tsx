import { Pressable, StyleSheet, Text, View } from "react-native";

import { go } from "../go";
import { useTheme } from "../theme";
import { Card, Icon, text } from "../ui";
import { CheckOutput } from "./CheckOutput";
import { PartBadge } from "./PartBadge";
import { checkLabel, type CheckResult } from "./team";

/** What the Tester found on this change. Under the AI's own report, because it is the more certain one of the two. */
export function CheckCard({ check }: { check: CheckResult }) {
  const theme = useTheme();
  const { state, older, output } = check;
  return (
    <Card>
      <View style={styles.row}>
        <PartBadge part="tester" state={state === "failed" && !older ? "failed" : state === "passed" ? "done" : "stopped"} size={36} />
        <View style={styles.grow}>
          <Text style={[text.strong, { color: theme.text }]}>{checkLabel(check)}</Text>
          <Text style={[text.small, { color: theme.muted }]}>Run by a machine on exactly this change, not said by an AI.</Text>
        </View>
      </View>
      {output && <CheckOutput value={output} />}
    </Card>
  );
}

/** From one run to the team it was a part of. */
export function TeamLink({ id }: { id: string }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Open the team this was a part of"
      onPress={() => go({ pathname: "/team/[id]", params: { id } })}
      style={({ pressed }) => [styles.link, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: theme.border }]}
    >
      <Icon name="people" size={18} color={theme.accent} />
      <Text style={[text.small, styles.grow, { color: theme.text, fontWeight: "600" }]}>A team worked on this. See who did what</Text>
      <Icon name="chevron-right" color={theme.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  grow: { flex: 1, gap: 1 },
  link: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, paddingHorizontal: 16 },
});
