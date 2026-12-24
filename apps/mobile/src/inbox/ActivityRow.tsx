import { Pressable, StyleSheet, Text, View } from "react-native";

import { AgentScope } from "../agent";
import { AgentMark } from "../AgentMark";
import { go } from "../go";
import { markOf } from "../mark";
import { type Theme, useTheme } from "../theme";
import { Icon, type IconName, text } from "../ui";
import { type Chat, resultOf, titleOf } from "./chats";
import { isWorking, saidIn, stateLabel, whereOf } from "./history";
import { onlyAnswered } from "./logic";
import type { RunLine, RunView } from "./types";

const look = (run: RunLine, theme: Theme): [IconName, string] => {
  const { state, mode } = run;
  if (onlyAnswered(saidIn(run))) return ["comment-discussion", theme.success];
  return state === "staged" ? ["check-circle-fill", theme.agent]
  : state === "failed" ? ["alert", theme.warning]
  : state === "discarded" ? ["trash", theme.muted]
  : state === "replaced" ? ["history", theme.muted]
  : state === "aside" ? ["git-compare", theme.muted]
  : mode === "ask" ? ["comment-discussion", theme.success]
  : ["check-circle-fill", theme.success];
};

/** One chat: what was asked, and what came of it last, in the colour of who did it. */
export const ActivityRow = (props: { chat: Chat; when: string }) => (
  <AgentScope agent={props.chat.last.agent}>
    <Row {...props} />
  </AgentScope>
);

function Row({ chat, when }: { chat: Chat; when: string }) {
  const theme = useTheme();
  const { first, messages } = chat;
  const run: RunLine & Pick<RunView, "stages"> = chat.last;
  const title = titleOf(first.asked);
  const detail = resultOf(run) || (run === first ? "" : titleOf(run.asked));
  const where = [whereOf(run), run.about?.title].filter(Boolean).join(" · ");
  const working = isWorking(run.state);
  const stage = run.stages?.find((s) => s.state === "running")?.label;
  const state = working && stage ? stage : stateLabel(run);
  const [icon, color] = look(run, theme);
  return (
    <Pressable
      accessible
      accessibilityRole="button"
      accessibilityLabel={[title, state, where, when, messages > 1 && `${messages} messages`, detail].filter(Boolean).join(", ")}
      onPress={() => go({ pathname: "/run/[id]", params: { id: run.id } })}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: run.state === "staged" ? theme.agent : theme.border }]}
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
      {detail !== "" && (
        <Text numberOfLines={2} style={[text.small, { color: theme.muted }]}>
          {detail}
        </Text>
      )}
      <View style={styles.row}>
        {working ? <AgentMark state={markOf(run.state)} size={20} /> : <Icon name={icon} size={14} color={color} />}
        <Text style={[text.small, styles.grow, { color: working ? theme.agent : color, fontWeight: "600" }]}>{state}</Text>
        {messages > 1 && (
          <>
            <Icon name="reply" size={14} color={theme.muted} />
            <Text style={[text.small, { color: theme.muted }]}>{messages}</Text>
          </>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 14, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1 },
});
