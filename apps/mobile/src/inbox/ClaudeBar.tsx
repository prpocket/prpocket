import { router } from "expo-router";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "../theme";
import { Icon, text } from "../ui";
import { isActive, RUN_LABEL } from "./logic";
import type { PrDetail, RunView } from "./types";
import { useElapsed } from "./useRun";

/** Always in reach at the bottom of a PR: ask, follow, review, or set up. */
export function ClaudeBar({ pr, run, onAsk }: { pr: PrDetail; run: RunView | null; onAsk: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const active = run !== null && isActive(run.state);
  const staged = run?.state === "staged";
  const elapsed = useElapsed(run?.createdAt, active && !staged);

  const stage = run?.stages?.find((s) => s.state === "running")?.label;

  const openRun = () => router.push({ pathname: "/run/[id]", params: { id: run!.id, branch: pr.head.branch } });
  const [label, hint, onPress] = active
    ? [RUN_LABEL[run.state], staged ? "Read it, then push it to the PR" : `${elapsed} · ${stage ?? "you can leave this page"}`, openRun]
    : pr.setup.ready
      ? ["Ask Claude", "Describe a change to this PR", onAsk]
      : ["Set up Claude", `Not ready in ${pr.head.owner}/${pr.head.repo} yet`, () => router.push({ pathname: "/setup/[id]", params: { id: pr.id } })];
  const solid = staged;

  return (
    <View style={[styles.dock, { backgroundColor: theme.background, borderColor: theme.border, paddingBottom: Math.max(insets.bottom, 12) }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}. ${hint}`}
        onPress={onPress}
        style={({ pressed }) => [
          styles.bar,
          { backgroundColor: solid ? theme.accent : theme.card, borderColor: theme.accent, opacity: pressed ? 0.8 : 1 },
        ]}
      >
        {active && !staged ? (
          <ActivityIndicator color={theme.accent} />
        ) : (
          <Icon name={staged ? "check-circle-fill" : pr.setup.ready ? "sparkle-fill" : "tools"} size={20} color={solid ? theme.onAccent : theme.accent} />
        )}
        <View style={styles.grow}>
          <Text style={[text.strong, { color: solid ? theme.onAccent : theme.text }]}>{label}</Text>
          <Text numberOfLines={1} style={[text.small, { color: solid ? theme.onAccent : theme.muted }]}>
            {hint}
          </Text>
        </View>
        <Icon name="chevron-right" color={solid ? theme.onAccent : theme.muted} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  dock: { paddingHorizontal: 14, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  bar: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1.5, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 10, minHeight: 60 },
  grow: { flex: 1 },
});
