import { Pressable, StyleSheet, Text, View } from "react-native";

import { AgentMark } from "../AgentMark";
import { go } from "../go";
import { whereOf } from "../inbox/history";
import { useTheme, useThemeOf } from "../theme";
import { Icon, type IconName, text } from "../ui";
import { PartBadge } from "./PartBadge";
import { atWork, PARTS, type TeamLine, teamLabel, teamTitle } from "./team";

/** A team in the list of chats: one line, whatever number of runs it took. `waits`: it needs the user. */
export function TeamCard({ team, when, waits }: { team: TeamLine; when: string; waits: boolean }) {
  const theme = useTheme();
  const own = useThemeOf(atWork(team));
  const { state, helpers, role } = team;
  const working = state === "working";
  const title = teamTitle(team);
  const label = teamLabel(team);
  const where = [whereOf(team), team.about.title].filter(Boolean).join(" · ");
  const [icon, color]: [IconName, string] =
    state === "plan" ? ["tasklist", theme.accent]
    : state === "paused" ? ["alert", theme.warning]
    : state === "stopped" ? ["circle-slash", theme.muted]
    : team.why === "open" || team.why === "unclear" ? ["alert", theme.warning]
    : ["check-circle-fill", theme.success];
  return (
    <Pressable
      accessible
      accessibilityRole="button"
      accessibilityLabel={["Team", title, label, where, when].filter(Boolean).join(", ")}
      onPress={() => go({ pathname: "/team/[id]", params: { id: team.id } })}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: waits ? theme.accent : theme.border }]}
    >
      <View style={styles.row}>
        <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.muted }]}>
          {where}
        </Text>
        <Text style={[text.small, { color: theme.muted }]}>{when}</Text>
      </View>
      <Text numberOfLines={2} style={[text.strong, { color: theme.text }]}>
        {title}
      </Text>
      <View style={styles.row}>
        {working ? <AgentMark agent={atWork(team)} state="working" size={20} /> : <Icon name={icon} size={14} color={color} />}
        <Text style={[text.small, styles.grow, { color: working ? own.agent : color, fontWeight: "600" }]}>{label}</Text>
        <View style={styles.team}>
          {PARTS.filter((part) => part === "tester" || helpers[part]).map((part) => (
            <PartBadge key={part} part={part} agent={part === "tester" ? undefined : (helpers[part] ?? undefined)} state={working && part === role ? "working" : "waiting"} size={24} />
          ))}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 14, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1 },
  team: { flexDirection: "row", gap: 6 },
});
