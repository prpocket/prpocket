// The frame of every screen: content scrolls under the glass bars at the top and the bottom.
import { createContext, type ReactNode, type Ref, useContext, useMemo, useState } from "react";
import { Platform, ScrollView, type ScrollViewProps, SectionList, type SectionListProps, type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "./theme";

const IOS = Platform.OS === "ios";

interface Room {
  room: number;
  setRoom: (height: number) => void;
}
/** The height of what floats at the bottom of this screen. */
export const DockRoom = createContext<Room>({ room: 0, setRoom: () => {} });
/** The height of the floating tab bar. iOS makes room for its own. */
export const TabRoom = createContext(0);

/** `plain` leaves out the colour behind the page, for screens with rows that must hide what scrolls behind them. */
export function Screen({ children, plain = false }: { children: ReactNode; plain?: boolean }) {
  const theme = useTheme();
  const [room, setRoom] = useState(0);
  const value = useMemo(() => ({ room, setRoom }), [room]);
  return (
    <DockRoom value={value}>
      <View style={[styles.screen, { backgroundColor: theme.background }, !plain && { backgroundImage: IOS ? theme.glow : `linear-gradient(to bottom, ${theme.background} 0%, transparent 22%), ${theme.glow}` }]}>{children}</View>
    </DockRoom>
  );
}

/** Keeps the last line clear of what floats over it. iOS adds the safe area itself. */
function useBottom(style: StyleProp<ViewStyle>): number {
  const { room } = useContext(DockRoom);
  const tabs = useContext(TabRoom);
  const { bottom } = useSafeAreaInsets();
  const own = StyleSheet.flatten(style)?.paddingBottom;
  return (typeof own === "number" ? own : 24) + (IOS ? Math.max(room - bottom, 0) : Math.max(room, tabs, bottom));
}

export function PageScroll({ contentContainerStyle, ...props }: ScrollViewProps) {
  const paddingBottom = useBottom(contentContainerStyle);
  return <ScrollView contentInsetAdjustmentBehavior="automatic" {...props} contentContainerStyle={[contentContainerStyle, styles.column, { paddingBottom }]} />;
}

export function PageList<Item, Section>({ contentContainerStyle, ...props }: SectionListProps<Item, Section> & { ref?: Ref<SectionList<Item, Section>> }) {
  const paddingBottom = useBottom(contentContainerStyle);
  return <SectionList contentInsetAdjustmentBehavior="automatic" {...props} contentContainerStyle={[contentContainerStyle, styles.column, { paddingBottom }]} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  // Lines stay readable on a tablet.
  column: { width: "100%", maxWidth: 760, alignSelf: "center" },
});
