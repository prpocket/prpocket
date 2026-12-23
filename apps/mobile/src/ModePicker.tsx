import { Pressable, StyleSheet, Text, View } from "react-native";

import { feelChoice } from "./haptics";
import { chooseMode, useMode } from "./mode";
import { MODE_LIST, MODES } from "./modes";
import { MODE_ICON } from "./ModeSwitch";
import { useTheme } from "./theme";
import { Icon, text } from "./ui";

/** The same choice as `ModeSwitch`, for someone who doesn't know the two modes yet. */
export function ModePicker() {
  const theme = useTheme();
  const chosen = useMode();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel="How you mostly work" style={styles.all}>
      {MODE_LIST.map((mode) => {
        const on = mode === chosen;
        const { says, means } = MODES[mode];
        return (
          <Pressable
            key={mode}
            accessible
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${says}. ${means}`}
            onPress={() => {
              if (!on) feelChoice();
              chooseMode(mode);
            }}
            style={({ pressed }) => [styles.row, { backgroundColor: on ? theme.accentSoft : theme.card, borderColor: on ? theme.accent : theme.border }, pressed && styles.pressed]}
          >
            <View style={[styles.badge, { backgroundColor: on ? theme.accentStrong : theme.accentSoft }]}>
              <Icon name={MODE_ICON[mode]} size={18} color={on ? "#ffffff" : theme.accent} />
            </View>
            <View style={styles.grow}>
              <Text style={[text.strong, { color: theme.text }]}>{says}</Text>
              <Text style={[text.small, { color: on ? theme.text : theme.muted }]}>{means}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: 10 },
  row: { flexDirection: "row", gap: 12, borderWidth: 1.5, borderRadius: 22, padding: 14 },
  badge: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  grow: { flex: 1, gap: 4 },
  pressed: { opacity: 0.7 },
});
