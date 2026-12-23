import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Icon, text } from "../ui";
import { Line } from "./Diff";
import type { DiffLine } from "./logic";

interface Props {
  path: string;
  line: DiffLine;
  /** The last line closes the file's card. */
  last: boolean;
  /** What the user wrote on this line and has not posted. */
  comment?: string;
  /** Missing when comments can't be written here. */
  onPress?: (path: string, line: DiffLine) => void;
}

const KIND: Partial<Record<DiffLine["kind"], string>> = { add: "Added line", del: "Removed line", context: "Line" };

/** One line of a file in a long list. Kept from drawing again while others change. */
export const DiffRow = memo(function DiffRow({ path, line, last, comment, onPress }: Props) {
  const theme = useTheme();
  const place = `${KIND[line.kind] ?? "Line"} ${line.number}`;
  const press = onPress && line.number !== undefined ? () => onPress(path, line) : undefined;
  return (
    <View style={[styles.row, last && styles.last, { backgroundColor: theme.card, borderColor: theme.border }]}>
      {press ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${place}: ${line.text.trim() || "empty"}`}
          accessibilityHint="Opens a comment on this line"
          onPress={press}
          style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}
        >
          {/* Text that can be selected would take the tap. The comment sheet shows the line as text to select. */}
          <Line line={line} wrap selectable={false} />
        </Pressable>
      ) : (
        <Line line={line} wrap />
      )}
      {comment !== undefined && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Your comment on ${place.toLowerCase()}, not posted yet: ${comment}`}
          accessibilityHint="Opens it to change or remove it"
          onPress={press}
          style={[styles.comment, { backgroundColor: theme.accentSoft, borderColor: theme.accent }]}
        >
          <Icon name="comment" color={theme.accent} />
          <Text numberOfLines={4} style={[text.small, styles.grow, { color: theme.text }]}>
            {comment.trim()}
          </Text>
          <Icon name="pencil" size={14} color={theme.accent} />
        </Pressable>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  row: { borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  last: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomLeftRadius: 16, borderBottomRightRadius: 16, paddingBottom: 6 },
  comment: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, margin: 8, paddingHorizontal: 12, paddingVertical: 8, borderLeftWidth: 3, borderRadius: 10 },
  grow: { flex: 1 },
});
