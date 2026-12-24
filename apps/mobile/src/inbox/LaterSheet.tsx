import { useState } from "react";
import { StyleSheet, Text } from "react-native";

import { useTheme } from "../theme";
import { text } from "../ui";
import { laterChoices } from "./later";
import { OptionRow, Options } from "./OptionRow";
import { Sheet } from "./Sheet";

const when = (until: number) => new Date(until).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" });

/** Until when a pull request is not suggested. */
export function LaterSheet({ name, onPick, onClose }: { name: string; onPick: (until: number | null) => void; onClose: () => void }) {
  const theme = useTheme();
  const [choices] = useState(() => laterChoices(Date.now()));
  return (
    <Sheet title="Not now" onClose={onClose}>
      <Text style={[text.small, styles.words, { color: theme.muted }]}>When should {name} be suggested again?</Text>
      <Options>
        {choices.map(({ label, until }) => (
          <OptionRow key={label} icon={until === null ? "bell" : "clock"} label={label} value={until === null ? undefined : when(until)} onPress={() => onPick(until)} />
        ))}
      </Options>
      <Text style={[text.small, styles.words, { color: theme.muted }]}>It stays in your list. It comes back sooner if somebody waits for your reply, checks start to fail, or a new conflict appears.</Text>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  words: { paddingHorizontal: 4 },
});
