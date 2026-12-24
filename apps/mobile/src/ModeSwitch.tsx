import { use, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { feelChoice } from "./haptics";
import { countForYou } from "./inbox/logic";
import { knownNow } from "./inbox/remember";
import { InboxContext } from "./inbox/useInbox";
import { chooseMode, useMode } from "./mode";
import { type Mode, MODE_LIST, MODES, otherMode, waitingText } from "./modes";
import { Segmented } from "./Segmented";
import { useTheme } from "./theme";
import { Icon, type IconName, text } from "./ui";

export const MODE_ICON: Record<Mode, IconName> = { contributing: "git-pull-request", maintaining: "eye" };

/** How many pull requests wait for the user there. Outside of the tabs it is what the lists said last. */
function useWaiting(mode: Mode): number {
  const inbox = use(InboxContext);
  const [known] = useState(knownNow);
  const { role } = MODES[mode];
  return countForYou((inbox ? inbox.lists[role].items : known.saved[role]?.items) ?? [], role);
}

/** Switches the whole app between the two modes, and says what waits in the other one. */
export function ModeSwitch() {
  const theme = useTheme();
  const mode = useMode();
  const other = otherMode(mode);
  const count = useWaiting(other);
  const waiting = waitingText(other, count);
  return (
    <View style={styles.all}>
      <Segmented
        role="radio"
        label="How you use the app now"
        options={MODE_LIST.map((key) => ({ key, label: MODES[key].title, icon: MODE_ICON[key], count: key === other ? count : 0 }))}
        value={mode}
        onChange={chooseMode}
      />
      <View style={styles.words}>
        <Text style={[text.small, { color: theme.muted }]}>{MODES[mode].means}</Text>
        {waiting && <Text style={[text.small, { color: theme.accent, fontWeight: "600" }]}>{waiting}</Text>}
      </View>
    </View>
  );
}

/** The same in one tap, for the title bar of the first tab: it names the list it brings. */
export function ModeButton() {
  const theme = useTheme();
  const other = otherMode(useMode());
  const count = useWaiting(other);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[`Switch to ${MODES[other].title}`, waitingText(other, count)].filter(Boolean).join(". ")}
      hitSlop={6}
      onPress={() => {
        feelChoice();
        chooseMode(other);
      }}
      style={({ pressed }) => [styles.button, pressed && styles.pressed]}
    >
      <Icon name={MODE_ICON[other]} color={theme.accent} />
      <Text numberOfLines={1} style={[text.small, styles.strong, { color: theme.accent }]}>
        {MODES[other].list}
      </Text>
      {count > 0 && (
        <View style={[styles.count, { backgroundColor: theme.accentSoft }]}>
          <Text style={[styles.countText, { color: theme.accent }]}>{count}</Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  all: { gap: 8 },
  words: { gap: 2, paddingHorizontal: 8 },
  button: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 36, paddingHorizontal: 8 },
  pressed: { opacity: 0.5 },
  strong: { fontWeight: "600" },
  count: { minWidth: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: "center" },
  countText: { fontSize: 12, lineHeight: 20, fontWeight: "700" },
});
