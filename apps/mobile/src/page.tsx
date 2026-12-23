// The frame of every screen: content scrolls under the glass bars at the top and the bottom.
import { useNavigation } from "expo-router";
import { createContext, type ReactElement, type ReactNode, type Ref, useContext, useLayoutEffect, useMemo, useState } from "react";
import { type NativeScrollEvent, type NativeSyntheticEvent, Platform, ScrollView, type ScrollViewProps, SectionList, type SectionListProps, type StyleProp, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LIQUID } from "./glass";
import { useTheme } from "./theme";
import { WarmLight } from "./WarmLight";

const IOS = Platform.OS === "ios";

interface Room {
  room: number;
  setRoom: (height: number) => void;
}
/** The height of what floats at the bottom of this screen. */
export const DockRoom = createContext<Room>({ room: 0, setRoom: () => {} });
/** The height of the floating tab bar. iOS makes room for its own. */
export const TabRoom = createContext(0);
/**
 * The title a page starts with, in large letters, or nothing for a page that has it only in its bar.
 * iOS has large titles of its own, but in the tabs they stay put and the page scrolls through them.
 */
export const BigTitle = createContext("");
/** Whether Claude works on anything for the user, for the pages in the tabs. */
export const ClaudeWorks = createContext(false);

/**
 * `plain` leaves out the colour behind the page, for screens with rows that must hide what scrolls behind them.
 * `working`: Claude works on what this page is about, so the page turns to its colour.
 */
export function Screen({ children, plain = false, working }: { children: ReactNode; plain?: boolean; working?: boolean }) {
  const theme = useTheme();
  const anywhere = useContext(ClaudeWorks);
  const warm = working ?? anywhere;
  const glow = warm ? theme.claudeGlow : theme.glow;
  const [room, setRoom] = useState(0);
  const value = useMemo(() => ({ room, setRoom }), [room]);
  return (
    <DockRoom value={value}>
      <View style={[styles.screen, { backgroundColor: theme.background }, !plain && { backgroundImage: IOS ? glow : `linear-gradient(to bottom, ${theme.background} 0%, transparent 22%), ${glow}` }]}>
        {children}
        {/* Last: iOS looks for the part that scrolls in the first place. */}
        <WarmLight on={warm} />
      </View>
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

/** The large title, and what moves it to the bar once it has scrolled away. */
function useBigTitle() {
  const big = useContext(BigTitle);
  const theme = useTheme();
  const navigation = useNavigation();
  const { top } = useSafeAreaInsets();
  const [gone, setGone] = useState(false);
  useLayoutEffect(() => {
    if (!big) return;
    navigation.setOptions({ headerTitle: gone ? big : "" });
    // What takes the place of this page, such as an error, has no large title.
    return () => navigation.setOptions({ headerTitle: big });
  }, [navigation, big, gone]);
  if (!big) return null;
  // The page starts under the see-through bar, so above zero.
  const start = -(top + BAR);
  return {
    title: (
      <Text accessibilityRole="header" style={[styles.big, { color: theme.text }]}>
        {big}
      </Text>
    ),
    scroll: {
      scrollEventThrottle: 16,
      onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => setGone(e.nativeEvent.contentOffset.y - start > BIG),
    },
  };
}

export function PageScroll({ contentContainerStyle, children, ...props }: ScrollViewProps) {
  const paddingBottom = useBottom(contentContainerStyle);
  const big = useBigTitle();
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic" {...big?.scroll} {...props} contentContainerStyle={[contentContainerStyle, styles.column, { paddingBottom }]}>
      {big?.title}
      {children}
    </ScrollView>
  );
}

interface ListProps<Item, Section> extends Omit<SectionListProps<Item, Section>, "ListHeaderComponent"> {
  ref?: Ref<SectionList<Item, Section>>;
  ListHeaderComponent?: ReactElement;
}

export function PageList<Item, Section>({ contentContainerStyle, ListHeaderComponent, ...props }: ListProps<Item, Section>) {
  const paddingBottom = useBottom(contentContainerStyle);
  const big = useBigTitle();
  const header = big ? (
    <View style={styles.header}>
      {big.title}
      {ListHeaderComponent}
    </View>
  ) : (
    ListHeaderComponent
  );
  return <SectionList contentInsetAdjustmentBehavior="automatic" {...big?.scroll} {...props} ListHeaderComponent={header} contentContainerStyle={[contentContainerStyle, styles.column, { paddingBottom }]} />;
}

/** The height of the bar of iOS, below the clock. */
const BAR = LIQUID ? 54 : 44;
/** How far a page scrolls until its large title is out of sight. */
const BIG = 46;

const styles = StyleSheet.create({
  big: { fontSize: 34, lineHeight: 41, fontWeight: "800", letterSpacing: -0.6, paddingHorizontal: 4 },
  header: { gap: 10 },
  screen: { flex: 1 },
  // Lines stay readable on a tablet.
  column: { width: "100%", maxWidth: 760, alignSelf: "center" },
});
