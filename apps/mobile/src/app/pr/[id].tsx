import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../Button";
import { Badges } from "../../inbox/Badges";
import { ApiError } from "../../inbox/http";
import { CHECK_LABEL, plainText, sortChecks, timeAgo } from "../../inbox/logic";
import { prSource } from "../../inbox/source";
import type { PrDetail, PrThread } from "../../inbox/types";
import { useTheme } from "../../theme";

const open = (url: string) => {
  if (url.startsWith("https://")) void Linking.openURL(url);
};

export default function PrScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { signOut } = useAuth();
  const [pr, setPr] = useState<{ detail: PrDetail; now: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const detail = await prSource.get(id);
      setPr({ detail, now: Date.now() });
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      const gone = e instanceof ApiError && e.code === "not_found";
      setError(gone ? "This pull request is no longer open." : e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setRefreshing(false);
    }
  }, [id, signOut]);

  useEffect(() => {
    // load() only sets state once the source has answered.
    queueMicrotask(() => void load());
  }, [load]);

  const card = [styles.card, { backgroundColor: theme.card, borderColor: theme.border }];
  const muted = [styles.small, { color: theme.muted }];
  const heading = [styles.heading, { color: theme.text }];
  const detail = pr?.detail;

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: detail ? `#${detail.number}` : "Pull request" }} />
      {!pr || !detail ? (
        <View style={styles.center}>
          {error ? (
            <>
              <Text accessibilityRole="alert" style={[styles.body, { color: theme.danger }]}>
                {error}
              </Text>
              <Button
                label="Try again"
                onPress={() => {
                  setError(null);
                  void load();
                }}
              />
            </>
          ) : (
            <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading pull request" />
          )}
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 16 }]}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              tintColor={theme.accent}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
            />
          }
        >
          {error && (
            <Text accessibilityRole="alert" style={[styles.body, { color: theme.danger }]}>
              {error}
            </Text>
          )}
          <Text style={muted}>
            {detail.owner}/{detail.repo}
          </Text>
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
            {detail.title}
          </Text>
          <Badges badges={detail.badges} />
          <Text style={muted}>
            Branch {detail.head.branch} · updated {timeAgo(detail.updatedAt, pr.now)}
          </Text>
          <Button label="Open on GitHub" onPress={() => open(detail.url)} />

          <Text accessibilityRole="header" style={heading}>
            Checks
          </Text>
          <View style={card}>
            {detail.checks.length === 0 && <Text style={muted}>No checks reported.</Text>}
            {sortChecks(detail.checks).map((check, i) => (
              <Pressable key={`${check.name}-${i}`} accessibilityRole="link" onPress={() => open(check.url)} style={styles.row}>
                <Text style={[styles.body, styles.grow, { color: theme.text }]}>{check.name}</Text>
                <Text style={[styles.small, { color: check.state === "failed" ? theme.danger : theme.muted }]}>
                  {CHECK_LABEL[check.state] ?? check.state}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text accessibilityRole="header" style={heading}>
            Comments ({detail.threads.length})
          </Text>
          {detail.threads.length === 0 && <Text style={muted}>No comments yet.</Text>}
          {/* Newest first: that is what needs an answer. */}
          {[...detail.threads].reverse().map((thread) => (
            <Comment key={thread.id} thread={thread} now={pr.now} />
          ))}

          <Text accessibilityRole="header" style={heading}>
            Claude
          </Text>
          <View style={card}>
            <Text style={[styles.body, { color: theme.text }]}>
              {detail.setup.ready ? "This repository looks ready for Claude." : "Claude is not set up for this repository yet."}
            </Text>
            {detail.setup.checks
              .filter((c) => c.status !== "ok")
              .map((c) => (
                <Text key={c.id} style={muted}>
                  • {c.message}
                </Text>
              ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
}

const PREVIEW_LINES = 8;

function Comment({ thread, now }: { thread: PrThread; now: number }) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const text = plainText(thread.body) || "(no readable text)";
  const long = text.length > 300 || text.split("\n").length > PREVIEW_LINES;
  const where = thread.path ? `${thread.path}${thread.line ? `:${thread.line}` : ""}` : null;

  return (
    <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <Text style={[styles.small, { color: theme.muted }]}>
        {thread.author || "deleted user"}
        {thread.isBot ? " (bot)" : ""} · {timeAgo(thread.at, now)}
      </Text>
      {where && <Text style={[styles.small, { color: theme.accent }]}>{where}</Text>}
      <Text style={[styles.body, { color: theme.text }]} numberOfLines={expanded ? undefined : PREVIEW_LINES}>
        {text}
      </Text>
      <View style={styles.row}>
        {long && (
          <Pressable accessibilityRole="button" hitSlop={10} onPress={() => setExpanded(!expanded)}>
            <Text style={[styles.small, { color: theme.accent }]}>{expanded ? "Show less" : "Show more"}</Text>
          </Pressable>
        )}
        <View style={styles.grow} />
        <Pressable accessibilityRole="link" hitSlop={10} onPress={() => open(thread.url)}>
          <Text style={[styles.small, { color: theme.accent }]}>Reply on GitHub</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  content: { padding: 14, gap: 10 },
  card: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 28 },
  grow: { flex: 1 },
  title: { fontSize: 20, fontWeight: "700" },
  heading: { fontSize: 17, fontWeight: "700", marginTop: 10 },
  body: { fontSize: 16 },
  small: { fontSize: 14 },
});
