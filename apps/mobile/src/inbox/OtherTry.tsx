import { StyleSheet, Text, View } from "react-native";

import { Button } from "../Button";
import { go } from "../go";
import { useTheme } from "../theme";
import { Card, Icon, text, TextButton } from "../ui";
import { canCompare, otherLine, rivals } from "./tries";
import type { RunView } from "./types";

/** On the page of one of two tries: how the other stands, and the way to compare them. */
export function OtherTry({ run, onOpen }: { run: RunView; onOpen: (id: string) => void }) {
  const theme = useTheme();
  if (!run.other) return null;
  const { id } = run.other;
  const two = rivals(run, run.other);
  return (
    <Card>
      <View style={styles.row}>
        <Icon name="git-compare" size={18} color={theme.accent} />
        <Text accessibilityRole="header" style={[text.strong, styles.grow, { color: theme.text }]}>
          {two ? `${two[0].name} and ${two[1].name}` : "Two tries"}
        </Text>
      </View>
      <Text style={[text.small, { color: theme.muted }]}>{otherLine(run)}</Text>
      {canCompare(run) ? (
        <Button kind="quiet" icon="git-compare" label="Compare the two" onPress={() => go({ pathname: "/compare/[id]", params: { id: run.id } })} />
      ) : (
        <TextButton label="Open the other try" icon="chevron-right" onPress={() => onOpen(id)} />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
});
