import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { go } from "../go";
import { useTheme } from "../theme";
import { Icon, text } from "../ui";
import { titleOf } from "./chats";
import { plainText, runLabel } from "./logic";
import { prSource } from "./source";
import type { RunView } from "./types";

const MOST = 6;

/** What the user said, on their side of the chat. */
export function Bubble({ value }: { value: string }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`You asked: ${value}`} accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={[styles.bubble, { backgroundColor: theme.claudeSoft }]}>
      <Text numberOfLines={open ? undefined : 4} style={[text.body, { color: theme.text }]}>
        {value}
      </Text>
    </Pressable>
  );
}

/** What was said before in this chat, oldest first. */
export function EarlierTurns({ run, branch }: { run: RunView; branch?: string }) {
  const theme = useTheme();
  const [earlier, setEarlier] = useState<RunView[]>([]);
  const { follows } = run;
  useEffect(() => {
    if (!follows) return;
    let stopped = false;
    void (async () => {
      const found: RunView[] = [];
      // One that was deleted ends the chat there.
      for (let id: string | undefined = follows; id && found.length < MOST; ) {
        const before: RunView | null = await prSource.getRun(id).catch(() => null);
        if (stopped || !before || found.some((one) => one.id === before.id)) break;
        found.unshift(before);
        id = before.follows;
      }
      if (!stopped) setEarlier(found);
    })();
    return () => {
      stopped = true;
    };
  }, [follows]);

  return earlier.map((one) => {
    const said = plainText(one.answer ?? one.report?.summary ?? one.reason ?? "").replace(/\s+/g, " ");
    return (
      <View key={one.id} style={styles.turn}>
        <View style={[styles.bubble, { backgroundColor: theme.raised }]}>
          <Text numberOfLines={3} style={[text.small, { color: theme.text }]}>
            {titleOf(one.instruction)}
          </Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={`${runLabel(one)}. ${said}. Open`} onPress={() => go({ pathname: "/run/[id]", params: { id: one.id, ...(branch ? { branch } : {}) } })} style={styles.reply}>
          <Icon name="sparkle-fill" size={14} color={theme.claudeMark} />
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
