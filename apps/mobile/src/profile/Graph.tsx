import { type ComponentRef, memo, useMemo, useRef, useState } from "react";
import { type GestureResponderEvent, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { text } from "../ui";
import { type Contributions, dayName, many, monthsOf, offsetOf, spokenYear } from "./profile";

const CELL = 13;
const STEP = CELL + 3;

/** A year of days, one column for each week, scrolled to today. A tap on a day says what it holds. */
export function Graph({ contributions }: { contributions: Contributions }) {
  const theme = useTheme();
  const { from, counts } = contributions;
  const offset = offsetOf(from);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const months = useMemo(() => monthsOf(contributions), [contributions]);
  const [chosen, setChosen] = useState<number | null>(null);
  const width = Math.ceil((counts.length + offset) / 7) * STEP;

  // One thing to press instead of hundreds. The squares themselves take no touches, so this place is within the whole.
  const choose = ({ nativeEvent }: GestureResponderEvent) => {
    // A browser has other names for them.
    const { locationX, locationY, offsetX, offsetY } = nativeEvent as typeof nativeEvent & { offsetX?: number; offsetY?: number };
    const index = Math.floor((locationX ?? offsetX) / STEP) * 7 + Math.floor((locationY ?? offsetY) / STEP) - offset;
    setChosen(index in counts && index !== chosen ? index : null);
  };
  const at = chosen !== null && chosen < counts.length ? chosen : null;
  return (
    <View style={styles.all}>
      <ScrollView
        ref={scroll}
        horizontal
        showsHorizontalScrollIndicator={false}
        onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
        // To the edges of the card.
        style={styles.scroll}
        contentContainerStyle={styles.content}
      >
        <View>
          <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[styles.months, { width }]}>
            {months.map(({ week, label }) => (
              <Text key={week} maxFontSizeMultiplier={1.2} style={[styles.month, { left: week * STEP, color: theme.muted }]}>
                {label}
              </Text>
            ))}
          </View>
          <Pressable accessibilityRole="image" accessibilityLabel={spokenYear(contributions)} onPress={choose} style={{ width, height: 7 * STEP }}>
            <Squares levels={contributions.levels} offset={offset} colors={theme.graph} />
            {at !== null && (
              <View
                pointerEvents="none"
                style={[styles.ring, { borderColor: theme.text, left: Math.floor((at + offset) / 7) * STEP - 2, top: ((at + offset) % 7) * STEP - 2 }]}
              />
            )}
          </Pressable>
        </View>
      </ScrollView>
      <View style={styles.foot}>
        <Text accessibilityLiveRegion="polite" style={[text.small, styles.grow, { color: at === null ? theme.muted : theme.text }]}>
          {at === null ? "Tap a day to see its number" : `${dayName(from, at)}: ${many(counts[at], "contribution")}`}
        </Text>
        <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={styles.legend}>
          <Text style={[styles.less, { color: theme.muted }]}>Less</Text>
          {theme.graph.map((color) => (
            <View key={color} style={[styles.sample, { backgroundColor: color }]} />
          ))}
          <Text style={[styles.less, { color: theme.muted }]}>More</Text>
        </View>
      </View>
    </View>
  );
}

/** Drawn once: choosing a day only moves the ring. */
const Squares = memo(function Squares({ levels, offset, colors }: { levels: string; offset: number; colors: string[] }) {
  const weeks = Math.ceil((levels.length + offset) / 7);
  return (
    <View pointerEvents="none" style={styles.weeks}>
      {Array.from({ length: weeks }, (_, week) => (
        <View key={week} style={styles.week}>
          {Array.from({ length: 7 }, (_, day) => {
            const level = levels[week * 7 + day - offset];
            return <View key={day} style={level === undefined ? styles.cell : [styles.cell, { backgroundColor: colors[Number(level)] ?? colors[0] }]} />;
          })}
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  all: { gap: 10 },
  scroll: { marginHorizontal: -18, flexGrow: 0 },
  content: { paddingHorizontal: 18 },
  months: { height: 18 },
  month: { position: "absolute", top: 0, fontSize: 11, lineHeight: 15 },
  weeks: { flexDirection: "row" },
  week: { width: STEP },
  cell: { width: CELL, height: CELL, borderRadius: 4, marginBottom: STEP - CELL },
  ring: { position: "absolute", width: CELL + 4, height: CELL + 4, borderRadius: 6, borderWidth: 2 },
  foot: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12, rowGap: 6 },
  grow: { flexGrow: 1 },
  legend: { flexDirection: "row", alignItems: "center", gap: 3 },
  less: { fontSize: 12, marginHorizontal: 3 },
  sample: { width: 11, height: 11, borderRadius: 3 },
});
