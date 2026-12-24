import { Pressable, StyleSheet, Text, View } from "react-native";

import { AgentMark } from "./AgentMark";
import { chooseAgent, useChoice } from "./agent";
import { type Agent, AGENT_LIST } from "./agents";
import { feelChoice } from "./haptics";
import { useTheme, useThemeOf } from "./theme";
import { text } from "./ui";

/** Which AI the user works with, with what each one needs. The whole app takes its name and its colour. */
export function AgentPicker() {
  const choice = useChoice() ?? "claude";
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="The AI you use" style={styles.all}>
      {AGENT_LIST.map((agent) => (
        <Row key={agent.id} agent={agent} on={agent.id === choice} />
      ))}
    </View>
  );
}

function Row({ agent, on }: { agent: Agent; on: boolean }) {
  const theme = useTheme();
  const own = useThemeOf(agent.id);
  return (
    <Pressable
      accessible
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={`${agent.name}. ${agent.price}. ${agent.needs}`}
      onPress={() => {
        if (on) return;
        feelChoice();
        chooseAgent(agent.id);
      }}
      style={({ pressed }) => [styles.row, { backgroundColor: on ? own.agentSoft : theme.card, borderColor: on ? own.agentMark : theme.border }, pressed && styles.pressed]}
    >
      <View style={[styles.badge, { backgroundColor: on ? own.agentStrong : own.agentSoft }]}>
        <AgentMark agent={agent.id} size={22} color={on ? "#ffffff" : undefined} />
      </View>
      <View style={styles.grow}>
        <View style={styles.line}>
          <Text style={[text.strong, styles.grow, { color: theme.text }]}>{agent.name}</Text>
          <Text style={[text.small, { color: on ? own.agent : theme.muted, fontWeight: "600" }]}>{agent.price}</Text>
        </View>
        <Text style={[text.small, { color: on ? theme.text : theme.muted }]}>{agent.needs}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  all: { gap: 10 },
  row: { flexDirection: "row", gap: 12, borderWidth: 1.5, borderRadius: 22, padding: 14 },
  badge: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  grow: { flex: 1, gap: 4 },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  pressed: { opacity: 0.7 },
});
