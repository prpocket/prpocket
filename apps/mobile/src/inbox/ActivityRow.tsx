import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { go } from "../go";
import { type Theme, useTheme } from "../theme";
import { Icon, type IconName, text } from "../ui";
import { isWorking, linesOf, saidIn, stateLabel, whereOf } from "./history";
import { onlyAnswered } from "./logic";
import type { RunLine, RunView } from "./types";

const look = (run: RunLine, theme: Theme): [IconName, string] => {
  const { state, mode } = run;
  if (onlyAnswered(saidIn(run))) return ["comment-discussion", theme.success];
  return state === "staged" ? ["check-circle-fill", theme.claude]
  : state === "failed" ? ["alert", theme.warning]
  : state === "discarded" ? ["trash", theme.muted]
  : state === "replaced" ? ["history", theme.muted]
  : state === "aside" ? ["git-compare", theme.muted]
  : mode === "ask" ? ["comment-discussion", theme.success]
  : ["check-circle-fill", theme.success];
};

/** One run in the Claude tab. */
export function ActivityRow({ run, when }: { run: RunLine & Pick<RunView, "stages">; when: string }) {
  const theme = useTheme();
  const { title, detail } = linesOf(run);
  const working = isWorking(run.state);
  const stage = run.stages?.find((s) => s.state === "running")?.label;
  const state = working && stage ? stage : stateLabel(run);
  const [icon, color] = look(run, theme);
  return (
    <Pressable
      accessible
      accessibilityRole="button"
      accessibilityLabel={[state, title, whereOf(run), when, detail].filter(Boolean).join(", ")}
      onPress={() => go({ pathname: "/run/[id]", params: { id: run.id } })}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: run.state === "staged" ? theme.claude : theme.border }]}
    >
      <View style={styles.row}>
        <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.muted }]}>
          {whereOf(run)}
        </Text>
        <Text style={[text.small, { color: theme.muted }]}>{when}</Text>
      </View>
      <Text numberOfLines={2} style={[text.strong, { color: theme.text }]}>
        {title}
      </Text>
      {detail !== "" && (
        <Text numberOfLines={2} style={[text.small, { color: theme.muted }]}>
          {detail}
        </Text>
      )}
      <View style={styles.row}>
        {working ? <ActivityIndicator size="small" color={theme.claude} /> : <Icon name={icon} size={14} color={color} />}
        <Text style={[text.small, styles.grow, { color: working ? theme.claude : color, fontWeight: "600" }]}>{state}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 14, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1 },
});
