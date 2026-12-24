import { type ReactNode, useContext, useLayoutEffect } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AgentMark } from "../AgentMark";
import { Glass } from "../glass";
import type { MarkState } from "../mark";
import { DockRoom } from "../page";
import { useTheme } from "../theme";
import { Icon, type IconName, isAgents, text } from "../ui";

/** Floats at the bottom of a Screen, clear of the home indicator, and tells the page how much room it takes. */
function Float({ children }: { children: ReactNode }) {
  const { setRoom } = useContext(DockRoom);
  const { bottom } = useSafeAreaInsets();
  // At once, so it never undoes the room of the dock that takes its place.
  useLayoutEffect(() => () => setRoom(0), [setRoom]);
  return (
    <View
      pointerEvents="box-none"
      onLayout={(e) => setRoom(Math.ceil(e.nativeEvent.layout.height))}
      style={[styles.float, { paddingBottom: Math.max(bottom - 8, 14) }]}
    >
      <View style={styles.column}>{children}</View>
    </View>
  );
}

/** A glass panel for the buttons of a screen. */
export function Dock({ children, row = false }: { children: ReactNode; row?: boolean }) {
  return (
    <Float>
      <Glass style={[styles.panel, row && styles.row]}>{children}</Glass>
    </Float>
  );
}

/** The one main action of a screen, always in reach. With `mark` it shows the AI at work in place of the icon. */
export function DockBar(props: { icon: IconName; label: string; hint: string; onPress: () => void; solid?: boolean; mark?: MarkState; agent?: boolean }) {
  const theme = useTheme();
  const { solid = false, agent = isAgents(props.icon) } = props;
  const mark = props.mark ?? (isAgents(props.icon) ? "idle" : null);
  const strong = agent ? theme.agentStrong : theme.accentStrong;
  const color = solid ? "#ffffff" : theme.text;
  return (
    <Float>
      <Pressable accessibilityRole="button" accessibilityLabel={`${props.label}. ${props.hint}`} onPress={props.onPress} style={({ pressed }) => pressed && styles.pressed}>
        <Glass interactive tint={solid ? strong : undefined} style={styles.bar}>
          <View style={[styles.badge, { backgroundColor: solid ? "rgba(255,255,255,0.2)" : strong }]}>
            {mark ? <AgentMark state={mark} size={26} color="#ffffff" /> : <Icon name={props.icon} size={20} color="#ffffff" />}
          </View>
          <View style={styles.grow}>
            <Text style={[text.strong, { color }]}>{props.label}</Text>
            <Text numberOfLines={1} style={[text.small, { color: solid ? "#ffffff" : theme.muted }]}>
              {props.hint}
            </Text>
          </View>
          <Icon name="chevron-right" color={solid ? "#ffffff" : theme.muted} />
        </Glass>
      </Pressable>
    </Float>
  );
}

const styles = StyleSheet.create({
  float: { position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: 14, paddingTop: 10 },
  column: { width: "100%", maxWidth: 732, alignSelf: "center" },
  panel: { borderRadius: 34, padding: 10, gap: 10 },
  row: { flexDirection: "row" },
  bar: { flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 34, paddingLeft: 10, paddingRight: 18, paddingVertical: 10, minHeight: 66 },
  badge: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  grow: { flex: 1 },
  pressed: { transform: [{ scale: 0.98 }] },
});
