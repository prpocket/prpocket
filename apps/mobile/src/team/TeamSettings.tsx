import { Pressable, StyleSheet, Text, View } from "react-native";

import { type AgentId, AGENT_LIST, AGENTS } from "../agents";
import { feelChoice } from "../haptics";
import type { SetupReport } from "../inbox/types";
import { useTheme, useThemeOf } from "../theme";
import { Icon, text } from "../ui";
import { PartBadge } from "./PartBadge";
import { canHelp, costNote, type HelperRole, type Helpers, PART_JOB, PART_NAME, PARTS } from "./team";

const WITHOUT: Partial<Record<HelperRole, string>> = { planner: "Skip the plan", reviewer: "Without a reviewer" };

interface Props {
  helpers: Helpers;
  /** Of the repository the team works in. */
  setup: SetupReport | undefined;
  onChange: (helpers: Helpers) => void;
  /** For an AI without a key there. */
  onSetup: () => void;
}

/** Who does what in a team. */
export function TeamSettings({ helpers, setup, onChange, onSetup }: Props) {
  const theme = useTheme();
  const missing = AGENT_LIST.filter(({ id }) => !canHelp(setup, id));
  return (
    <>
      {PARTS.map((part) => {
        const agent = part === "tester" ? undefined : helpers[part];
        const without = part === "tester" ? undefined : WITHOUT[part];
        return (
          <View key={part} style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.head}>
              <PartBadge part={part} agent={agent ?? undefined} state={agent || part === "tester" ? "done" : "left"} plain size={40} />
              <View style={styles.grow}>
                <Text style={[text.strong, { color: theme.text }]}>{PART_NAME[part]}</Text>
                <Text style={[text.small, { color: theme.muted }]}>{PART_JOB[part]}</Text>
              </View>
            </View>
            {part !== "tester" && (
              <View accessibilityRole="radiogroup" accessibilityLabel={`Who is the ${PART_NAME[part]}`} style={styles.choices}>
                {AGENT_LIST.map(({ id }) => (
                  <Choice key={id} agent={id} on={agent === id} ready={canHelp(setup, id)} onPick={() => onChange({ ...helpers, [part]: id })} onSetup={onSetup} />
                ))}
                {without && <Without label={without} on={agent === null} onPick={() => onChange({ ...helpers, [part]: null })} />}
              </View>
            )}
          </View>
        );
      })}
      <Text style={[text.small, styles.note, { color: theme.muted }]}>
        {costNote(helpers)} If the check fails or the Reviewer finds something, the Coder fixes it, at most twice. Then the team stops and shows you what is left.
      </Text>
      {missing.length > 0 && missing.length < AGENT_LIST.length && (
        <Text style={[text.small, styles.note, { color: theme.muted }]}>
          {missing.map((a) => a.name).join(" and ")} {missing.length === 1 ? "has" : "have"} no key in this fork yet. Tap one to add it.
        </Text>
      )}
    </>
  );
}

function Choice({ agent, on, ready, onPick, onSetup }: { agent: AgentId; on: boolean; ready: boolean; onPick: () => void; onSetup: () => void }) {
  const theme = useTheme();
  const own = useThemeOf(agent);
  const { name } = AGENTS[agent];
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      accessibilityLabel={ready ? name : `${name}, not set up here`}
      accessibilityHint={ready ? undefined : "Opens the setup"}
      onPress={() => {
        if (!ready) return onSetup();
        if (!on) feelChoice();
        onPick();
      }}
      style={styles.target}
    >
      <View style={[styles.chip, { backgroundColor: on ? own.agentStrong : ready ? own.agentSoft : theme.raised }]}>
        {!ready && <Icon name="key" size={13} color={theme.muted} />}
        <Text style={[styles.label, { color: on ? "#ffffff" : ready ? own.agent : theme.muted }]}>{name}</Text>
      </View>
    </Pressable>
  );
}

function Without({ label, on, onPick }: { label: string; on: boolean; onPick: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: on }}
      onPress={() => {
        if (!on) feelChoice();
        onPick();
      }}
      style={styles.target}
    >
      <View style={[styles.chip, { backgroundColor: on ? theme.accentStrong : theme.raised }]}>
        <Text style={[styles.label, { color: on ? "#ffffff" : theme.text }]}>{label}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 14, gap: 6 },
  head: { flexDirection: "row", alignItems: "center", gap: 12 },
  grow: { flex: 1, gap: 2 },
  choices: { flexDirection: "row", flexWrap: "wrap", columnGap: 8 },
  target: { minHeight: 44, justifyContent: "center" },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7 },
  label: { fontSize: 14, lineHeight: 19, fontWeight: "600" },
  note: { paddingHorizontal: 4 },
});
