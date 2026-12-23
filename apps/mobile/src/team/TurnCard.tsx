import { Pressable, StyleSheet, Text, View } from "react-native";

import { AGENTS } from "../agents";
import { AgentScope } from "../agent";
import { go } from "../go";
import { plainText } from "../inbox/logic";
import { LongText } from "../inbox/LongText";
import { useElapsed } from "../inbox/useRun";
import { useTheme } from "../theme";
import { Card, Icon, text } from "../ui";
import { CheckOutput } from "./CheckOutput";
import { PartBadge } from "./PartBadge";
import { PART_NAME, saidBy, tookOf, type Turn } from "./team";

interface Props {
  turn: Turn;
  /** How much of what was said shows at first. */
  lines: number;
  /** Already said elsewhere on the page. */
  known?: string;
}

/** What one of the team did or is doing: who it is, how long it took, and what came of it. */
export const TurnCard = (props: Props) => (
  <AgentScope agent={props.turn.agent}>
    <Turned {...props} />
  </AgentScope>
);

function Turned({ turn, lines, known }: Props) {
  const theme = useTheme();
  const { part, agent, state, label, step, startedAt, task } = turn;
  const working = state === "working";
  const elapsed = useElapsed(startedAt, working);
  const time = working ? (startedAt ? elapsed : null) : tookOf(turn);
  const said = saidBy(turn);
  const reason = state === "failed" && task.reason && task.reason !== known ? plainText(task.reason) : null;
  const { runId } = task;
  const color = state === "failed" ? theme.danger : working && agent ? theme.agent : theme.text;
  return (
    <Card style={working && agent ? { borderColor: theme.agentMark, borderWidth: 1 } : undefined}>
      <Pressable
        accessible
        accessibilityRole={runId ? "button" : "text"}
        accessibilityLabel={[PART_NAME[part], agent && AGENTS[agent].name, label, step, time].filter(Boolean).join(", ")}
        accessibilityHint={runId ? "Opens the whole run" : undefined}
        accessibilityLiveRegion={working ? "polite" : undefined}
        disabled={!runId}
        onPress={() => runId && go({ pathname: "/run/[id]", params: { id: runId } })}
        style={({ pressed }) => [styles.head, pressed && styles.pressed]}
      >
        <PartBadge part={part} agent={agent} state={state} size={40} />
        <View style={styles.words}>
          <View style={styles.line}>
            <Text style={[text.small, { color: theme.muted, fontWeight: "600" }]}>
              {PART_NAME[part]}
              {agent && <Text style={{ color: theme.agent }}>{`  ${AGENTS[agent].name}`}</Text>}
            </Text>
            <View style={styles.grow} />
            {time && <Text style={[text.small, styles.numbers, { color: theme.muted }]}>{time}</Text>}
          </View>
          <Text style={[text.strong, { color }]}>{label}</Text>
          {step && (
            <Text numberOfLines={1} style={[text.small, { color: theme.muted }]}>
              {step}
            </Text>
          )}
        </View>
        {runId && <Icon name="chevron-right" color={theme.muted} />}
      </Pressable>
      {said !== "" && <LongText value={said} lines={lines} />}
      {reason && (
        <Text selectable style={[text.body, { color: theme.text }]}>
          {reason}
        </Text>
      )}
      {part === "tester" && task.check?.output && <CheckOutput value={task.check.output} />}
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  pressed: { opacity: 0.6 },
  words: { flex: 1, gap: 1 },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1 },
  numbers: { fontVariant: ["tabular-nums"] },
});
