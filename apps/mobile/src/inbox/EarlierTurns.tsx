import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { AgentScope } from "../agent";
import { go } from "../go";
import { useTheme } from "../theme";
import { Icon, text } from "../ui";
import { resultOf, titleOf } from "./chats";
import { runLabel } from "./logic";
import { prSource } from "./source";
import type { RunLine, RunView } from "./types";

/** What the user said, on their side of the chat. */
export function Bubble({ value }: { value: string }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`You asked: ${value}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={[styles.bubble, { backgroundColor: theme.agentSoft }]}>
      <Text numberOfLines={open ? undefined : 4} style={[text.body, { color: theme.text }]}>
        {value}
      </Text>
    </Pressable>
  );
}

const Mark = () => <Icon name="sparkle-fill" size={14} color={useTheme().agentMark} />;

/** What was said before in this chat, oldest first. */
export function EarlierTurns({ run, branch }: { run: RunView; branch?: string }) {
  const theme = useTheme();
  const [earlier, setEarlier] = useState<RunLine[]>([]);
  const { id, follows } = run;
  useEffect(() => {
    if (!follows) return;
    let stopped = false;
    // The page is worth showing without them.
    prSource.getEarlier(id).then((found) => !stopped && setEarlier(found), () => undefined);
    return () => {
      stopped = true;
    };
  }, [id, follows]);

  return earlier.map((one) => {
    const said = resultOf(one);
    return (
      <View key={one.id} style={styles.turn}>
        <View style={[styles.bubble, { backgroundColor: theme.raised }]}>
          <Text numberOfLines={3} style={[text.small, { color: theme.text }]}>
            {titleOf(one.asked)}
          </Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`${runLabel(one)}. ${said}. Open`} onPress={() => go({ pathname: "/run/[id]", params: { id: one.id, ...(branch ? { branch } : {}) } })} style={styles.reply}>
          <AgentScope agent={one.agent}>
            <Mark />
          </AgentScope>
          <Text numberOfLines={3} style={[text.small, styles.grow, { color: theme.muted }]}>
            {said || runLabel(one)}
          </Text>
          <Icon name="chevron-right" size={14} color={theme.muted} />
        </Pressable>
      </View>
    );
  });
}

const styles = StyleSheet.create({
  turn: { gap: 8 },
  bubble: { alignSelf: "flex-end", maxWidth: "88%", borderRadius: 22, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 10 },
  reply: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 6, minHeight: 32 },
  grow: { flex: 1 },
});
