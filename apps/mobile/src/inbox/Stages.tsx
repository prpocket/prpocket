import { StyleSheet, Text, View } from "react-native";

import { AgentMark } from "../AgentMark";
import { useTheme } from "../theme";
import { Icon, text } from "../ui";
import type { RunStage } from "./types";
import { useElapsed } from "./useRun";

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** What a run is doing right now, step by step. */
export function Stages({ stages }: { stages: RunStage[] }) {
  return (
    <View style={styles.list}>
      {stages.map((stage) => (
        <Stage key={stage.label} stage={stage} />
      ))}
    </View>
  );
}

function Stage({ stage }: { stage: RunStage }) {
  const theme = useTheme();
  const running = stage.state === "running";
  const elapsed = useElapsed(stage.startedAt, running);
  const time = running ? (stage.startedAt ? elapsed : "") : stage.seconds === undefined ? "" : clock(stage.seconds);
  return (
    <View accessible accessibilityLabel={`${stage.label}, ${stage.state}`} style={styles.row}>
      <View style={styles.mark}>
        {running ? (
          <AgentMark state="working" size={20} />
        ) : stage.state === "done" ? (
          <Icon name="check-circle-fill" size={16} color={theme.success} />
        ) : stage.state === "failed" ? (
          <Icon name="x-circle-fill" size={16} color={theme.danger} />
        ) : (
          <Icon name="circle" size={16} color={theme.muted} />
        )}
      </View>
      <Text style={[text.body, styles.grow, { color: stage.state === "waiting" ? theme.muted : theme.text, fontWeight: running ? "600" : "400" }]}>
        {stage.label}
      </Text>
      <Text style={[text.small, styles.numbers, { color: theme.muted }]}>{time}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10, paddingVertical: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  mark: { width: 20, alignItems: "center" },
  grow: { flex: 1 },
  numbers: { fontVariant: ["tabular-nums"] },
});
