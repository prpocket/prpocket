import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useChoice } from "../agent";
import { AGENTS } from "../agents";
import { go } from "../go";
import { Sheet } from "../inbox/Sheet";
import type { RunMode, SetupReport } from "../inbox/types";
import { Segmented } from "../Segmented";
import { useTheme } from "../theme";
import { Icon, text, TextButton } from "../ui";
import { PartBadge } from "./PartBadge";
import { pickTeam, useTeamPick } from "./pick";
import { costNote, helpersHere, type Helpers, PART_NAME, PARTS, takesTeam } from "./team";
import { TeamSettings } from "./TeamSettings";

export interface TeamStartChoice {
  /** Whether a change can be made here at all. */
  offered: boolean;
  /** The next change goes to a team. */
  on: boolean;
  helpers: Helpers;
  /** False when this fork's workflow is too old for it. */
  ready: boolean;
  setup: SetupReport | undefined;
}

/** Whether what the user is writing goes to one AI or to a team. `setup`: as the server sent it, not for one AI only. */
export function useTeamStart(mode: RunMode, setup: SetupReport | undefined, readOnly = false): TeamStartChoice {
  const pick = useTeamPick();
  const chosen = useChoice() ?? "claude";
  const offered = mode === "change" && !readOnly;
  const on = offered && pick.team;
  return { offered, on, helpers: helpersHere(pick, chosen, setup), ready: !on || takesTeam(setup), setup };
}

interface Props {
  team: TeamStartChoice;
  /** For the way to the setup. */
  workId: string;
  onIssue?: boolean;
  busy: boolean;
  /** Already on a sheet, where the settings open in place. */
  inSheet?: boolean;
}

/** One AI or a team, next to a normal start. */
export function TeamChoice({ team, workId, onIssue = false, busy, inSheet = false }: Props) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const { on, helpers, setup } = team;
  if (!team.offered) return null;
  const toSetup = () => go({ pathname: "/setup/[id]", params: { id: workId, ...(onIssue ? { issue: "1" } : {}) } });
  const settings = <TeamSettings helpers={helpers} setup={setup} onChange={(next) => pickTeam({ helpers: next })} onSetup={toSetup} />;
  const who = PARTS.flatMap((part) => (part === "tester" || !helpers[part] ? [] : [`${PART_NAME[part]} ${AGENTS[helpers[part]].name}`])).join(", ");
  return (
    <View style={styles.all}>
      <Segmented
        role="radio"
        label="Who does it"
        disabled={busy}
        options={[
          { key: "one", label: "One AI", icon: "sparkle-fill", hint: "It makes the change on its own" },
          { key: "team", label: "A team", icon: "people", hint: "One plans, one writes the code, a machine tests it, and one reviews it" },
        ]}
        value={on ? "team" : "one"}
        onChange={(key) => pickTeam({ team: key === "team" })}
      />
      {on && !team.ready && setup && (
        <View style={[styles.note, { backgroundColor: theme.notice }]}>
          <Text style={[text.small, { color: theme.onNotice }]}>A team needs the newest workflow in your fork, because a machine tests the change there.</Text>
          <TextButton icon="tools" color={theme.onNotice} label="Update the workflow" onPress={toSetup} />
        </View>
      )}
      {on && team.ready && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${who}. ${costNote(helpers)} Change who does what`}
          accessibilityState={{ expanded: open, disabled: busy }}
          disabled={busy}
          onPress={() => setOpen(!open)}
          style={({ pressed }) => [styles.team, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: theme.border }]}
        >
          <View style={styles.badges}>
            {PARTS.filter((part) => part === "tester" || helpers[part]).map((part) => (
              <PartBadge key={part} part={part} agent={part === "tester" ? undefined : (helpers[part] ?? undefined)} state="done" plain size={32} />
            ))}
          </View>
          <View style={styles.grow}>
            <Text style={[text.small, { color: theme.text, fontWeight: "600" }]}>{helpers.planner ? "Starts with a plan for you to approve" : "Starts with the change"}</Text>
            <Text style={[text.small, { color: theme.muted }]}>{costNote(helpers)}</Text>
          </View>
          <Icon name={open ? "chevron-up" : "sliders"} color={theme.accent} />
        </Pressable>
      )}
      {on && open && inSheet && settings}
      {on && open && !inSheet && (
        <Sheet title="Your team" close="Done" onClose={() => setOpen(false)}>
          {settings}
        </Sheet>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: 10 },
  note: { borderRadius: 22, padding: 14, gap: 6 },
  team: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 12, minHeight: 56 },
  badges: { flexDirection: "row", gap: 4 },
  grow: { flex: 1, gap: 1 },
});
