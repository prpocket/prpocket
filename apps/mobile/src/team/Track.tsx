import { StyleSheet, Text, View } from "react-native";

import { AGENTS } from "../agents";
import { useTheme, useThemeOf } from "../theme";
import { PartBadge } from "./PartBadge";
import { PART_NAME, type TeamView, type TrackStop, trackOf } from "./team";

const SAID: Record<TrackStop["state"], string> = { waiting: "waits", working: "at work", done: "done", failed: "found a problem", stopped: "stopped", left: "not used" };

/** The whole team in a row, with who is at work. */
export function Track({ team }: { team: Pick<TeamView, "tasks" | "helpers" | "state"> }) {
  const stops = trackOf(team);
  const label = stops.map(({ part, agent, state }) => `${PART_NAME[part]}${agent ? `, ${AGENTS[agent].name}` : ""}, ${SAID[state]}`).join(". ");
  return (
    <View accessible accessibilityLabel={label} style={styles.row}>
      {stops.map((stop, i) => (
        <Stop key={stop.part} stop={stop} first={i === 0} last={i === stops.length - 1} />
      ))}
    </View>
  );
}

function Stop({ stop: { part, agent, state }, first, last }: { stop: TrackStop; first: boolean; last: boolean }) {
  const theme = useTheme();
  const own = useThemeOf(agent ?? "claude");
  const reached = state !== "waiting" && state !== "left";
  // Half of the way there, and half of the way on.
  const line = (shown: boolean, on: boolean) => <View style={[styles.line, shown && { backgroundColor: on ? theme.muted : theme.border }]} />;
  return (
    <View style={styles.stop}>
      <View style={styles.way}>
        {line(!first, reached)}
        <PartBadge part={part} agent={agent} state={state} />
        {line(!last, reached && state !== "working")}
      </View>
      <Text numberOfLines={1} style={[styles.name, { color: reached ? theme.text : theme.muted }]}>
        {PART_NAME[part]}
      </Text>
      <Text numberOfLines={1} style={[styles.agent, { color: agent && reached ? own.agent : theme.muted }]}>
        {agent ? AGENTS[agent].name : "No AI"}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", paddingTop: 6 },
  stop: { flex: 1, alignItems: "center", gap: 2 },
  way: { flexDirection: "row", alignItems: "center", alignSelf: "stretch", gap: 6, paddingBottom: 6 },
  line: { flex: 1, height: 2, borderRadius: 1 },
  name: { fontSize: 13, lineHeight: 17, fontWeight: "700" },
  agent: { fontSize: 12, lineHeight: 16, fontWeight: "600" },
});
