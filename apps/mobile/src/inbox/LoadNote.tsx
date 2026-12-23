import { StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Icon, text, TextButton } from "../ui";
import { timeAgo } from "./logic";

interface Props {
  /** Why the last try failed, or null. */
  problem: string | null;
  loading?: boolean;
  /** When what is on screen was read, unless the screen says so itself. */
  at?: number;
  now: number;
  onRetry: () => void;
}

/** One quiet line over a page that shows what is already known: that it is being updated, or could not be. */
export function LoadNote({ problem, loading = false, at, now, onRetry }: Props) {
  const theme = useTheme();
  const age = at === undefined || now - at < 60_000 ? null : timeAgo(new Date(at).toISOString(), now);
  if (!problem) return loading && age ? <Text style={[text.small, { color: theme.muted }]}>Loaded {age} · Updating…</Text> : null;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.note}>
      <Icon name="cloud-offline" color={theme.muted} />
      <Text style={[text.small, styles.grow, { color: theme.muted }]}>
        {problem}
        {age && ` Showing what was loaded ${age}.`}
      </Text>
      <TextButton label={loading ? "Trying…" : "Try again"} disabled={loading} onPress={onRetry} />
    </View>
  );
}

const styles = StyleSheet.create({
  note: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingHorizontal: 4 },
  grow: { flex: 1 },
});
