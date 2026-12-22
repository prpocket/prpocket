import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Avatar, Icon, type IconName, text } from "../ui";
import { labelColor } from "./labels";
import type { Label } from "./types";

interface Props {
  number: number;
  title: string;
  author: string;
  /** Short facts under the title. */
  facts: { icon: IconName; text: string; strong?: boolean }[];
  labels: Label[];
  /** At the top right. */
  when: string;
  hint: string;
  busy?: boolean;
  onPress: () => void;
}

/** One open pull request or issue of a project. */
export function BoardRow({ number, title, author, facts, labels, when, hint, busy = false, onPress }: Props) {
  const theme = useTheme();
  let corner: ReactNode = <Text style={[text.small, { color: theme.muted }]}>{when}</Text>;
  if (busy) corner = <ActivityIndicator color={theme.accent} />;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, `number ${number}`, `by ${author}`, ...facts.map((f) => f.text), ...labels.map((l) => l.name), when].join(", ")}
      accessibilityHint={hint}
      accessibilityState={{ busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: theme.border }]}
    >
      <View style={styles.row}>
        <Avatar login={author} size={20} />
        <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.muted }]}>
          {author} · #{number}
        </Text>
        {corner}
      </View>
      <Text numberOfLines={3} style={[text.strong, { color: theme.text }]}>
        {title}
      </Text>
      <View style={styles.facts}>
        {facts.map((fact) => (
          <View key={fact.text} style={styles.fact}>
            <Icon name={fact.icon} size={13} color={fact.strong ? theme.accent : theme.muted} />
            <Text style={[text.small, { color: fact.strong ? theme.accent : theme.muted, fontWeight: fact.strong ? "600" : "400" }]}>{fact.text}</Text>
          </View>
        ))}
      </View>
      {labels.length > 0 && (
        <View style={styles.facts}>
          {labels.map((label) => (
            <View key={label.name} style={[styles.label, { borderColor: theme.border }]}>
              <View style={[styles.dot, { backgroundColor: labelColor(label.color, theme.muted) }]} />
              <Text numberOfLines={1} style={[styles.labelText, { color: theme.muted }]}>
                {label.name}
              </Text>
            </View>
          ))}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 14, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1 },
  facts: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 6 },
  fact: { flexDirection: "row", alignItems: "center", gap: 5 },
  label: { flexDirection: "row", alignItems: "center", gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, maxWidth: "100%" },
  dot: { width: 8, height: 8, borderRadius: 4 },
  labelText: { fontSize: 12, fontWeight: "600", flexShrink: 1 },
});
