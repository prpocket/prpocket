import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Icon, text } from "../ui";
import { type Reaction, REACTION } from "./edit";
import type { PrThread } from "./types";

interface Props {
  comment: PrThread;
  /** What the user gave since the page was opened. */
  given: ReadonlySet<Reaction>;
  /** Missing where GitHub doesn't take reactions from here. */
  onReact?: (content: Reaction) => void;
}

/** The reactions to a comment, and a way to add one. */
export function Reactions({ comment, given, onReact }: Props) {
  const theme = useTheme();
  const [choosing, setChoosing] = useState(false);
  const all = Object.keys(REACTION) as Reaction[];
  const shown = choosing ? all : all.filter((r) => (comment.reactions?.[r] ?? 0) > 0);
  if (shown.length === 0 && !onReact) return null;
  return (
    <View style={styles.row}>
      {shown.map((content) => {
        const count = comment.reactions?.[content] ?? 0;
        const mine = given.has(content);
        return (
          <Pressable
            key={content}
            accessibilityRole="button"
            accessibilityState={{ selected: mine, disabled: !onReact }}
            accessibilityLabel={`${REACTION[content].name}${count > 0 ? `, ${count}` : ""}`}
            disabled={!onReact}
            hitSlop={4}
            onPress={() => {
              setChoosing(false);
              onReact?.(content);
            }}
            style={[styles.pill, { backgroundColor: theme.raised, borderColor: mine ? theme.accent : "transparent" }]}
          >
            <Text style={styles.emoji}>{REACTION[content].emoji}</Text>
            {count > 0 && <Text style={[text.small, { color: mine ? theme.accent : theme.muted, fontWeight: "600" }]}>{count}</Text>}
          </Pressable>
        );
      })}
      {onReact && (
        <Pressable accessibilityRole="button" accessibilityLabel={choosing ? "Close reactions" : "Add a reaction"} hitSlop={8} onPress={() => setChoosing(!choosing)} style={[styles.pill, styles.add, { backgroundColor: theme.raised }]}>
          <Icon name={choosing ? "x" : "smiley"} color={theme.muted} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  pill: { minHeight: 32, flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, borderRadius: 999, borderWidth: 1, borderColor: "transparent" },
  add: { justifyContent: "center" },
  emoji: { fontSize: 15 },
});
