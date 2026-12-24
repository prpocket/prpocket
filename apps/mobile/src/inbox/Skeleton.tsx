import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, type DimensionValue, StyleSheet, View } from "react-native";

import { useTheme } from "../theme";
import { Card, MARK } from "../ui";

/** Grey lines where text will be. */
function Bar({ width, height = 14 }: { width: DimensionValue; height?: number }) {
  const theme = useTheme();
  return <View style={{ width, height, borderRadius: height / 2, backgroundColor: theme.raised }} />;
}

/** Cards in the shape of the list or page that is loading. */
export function Skeleton({ label, cards = 4, page = false }: { label: string; cards?: number; page?: boolean }) {
  const theme = useTheme();
  const [opacity] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const pulse = Animated.loop(
      Animated.sequence([0.5, 1].map((toValue) => Animated.timing(opacity, { toValue, duration: 800, useNativeDriver: true }))),
    );
    let stopped = false;
    AccessibilityInfo.isReduceMotionEnabled().then(
      (reduced) => {
        if (!reduced && !stopped) pulse.start();
      },
      () => undefined,
    );
    return () => {
      stopped = true;
      pulse.stop();
    };
  }, [opacity]);
  return (
    <Animated.View accessible accessibilityRole="progressbar" accessibilityLabel={label} style={[styles.list, { opacity }]}>
      {Array.from({ length: cards }, (_, i) => (
        <Card key={i} style={page ? undefined : styles.row}>
          {!page && <View style={[styles.mark, { backgroundColor: theme.raised }]} />}
          <View style={styles.lines}>
            {!page && <Bar width="45%" height={12} />}
            <Bar width={i % 2 ? "70%" : "90%"} />
            <Bar width={i % 2 ? "85%" : "55%"} />
            {page && <Bar width="75%" />}
          </View>
        </Card>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  row: { flexDirection: "row", padding: 14 },
  lines: { flexGrow: 1, flexShrink: 1, gap: 12 },
  mark: { width: MARK, height: MARK, borderRadius: MARK / 2 },
});
