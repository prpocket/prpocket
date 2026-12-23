import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { RefreshControl, SectionList, StyleSheet, Text, View } from "react-native";

import { Button } from "../Button";
import { USE_SAMPLE_DATA } from "../config";
import { useTheme } from "../theme";
import { SectionTitle, text, TextButton } from "../ui";
import { FilterBar } from "./FilterBar";
import { LoadNote } from "./LoadNote";
import { filterPrs, groupInbox, presentBadges, timeAgo } from "./logic";
import { PrCard } from "./PrCard";
import { Skeleton } from "./Skeleton";
import type { Badge, Role } from "./types";
import { useSharedInbox } from "./useInbox";

const WORDS: Record<Role, { loading: string; empty: string; explain: string; next: string; action: string }> = {
  author: {
    loading: "Loading your pull requests.",
    empty: "No open pull requests",
    explain: "Pull requests you open on public GitHub projects appear here, with what each one needs from you.",
    next: "Want to start one? Add a project, look at its issues, and pick one that is free to take.",
    action: "Find something to work on",
  },
  reviewer: {
    loading: "Loading pull requests to review.",
    empty: "Nothing to review",
    explain:
      "Other people's open pull requests appear here when they ask for your review, when you have already reviewed them, or when they are in your own repositories.",
    next: "Looking after a project? Add it to see everything open there, sorted by whose turn it is.",
    action: "Add a project",
  },
};

/** One tab's list: the user's own pull requests, or the ones to review. */
export function ListScreen({ role }: { role: Role }) {
  const theme = useTheme();
  const { lists, refreshing, syncing, syncFailed, now, open, refresh, retry, loadMore } = useSharedInbox();
  const { items, nextCursor, syncedAt, error } = lists[role];
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Badge | null>(null);
  const words = WORDS[role];

  // Also on the way back from a pull request, which may have changed there.
  useFocusEffect(useCallback(() => open(role), [open, role]));

  const badges = presentBadges(items ?? []);
  // The last PR with the chosen badge may be gone after a refresh.
  const badge = chosen && badges.includes(chosen) ? chosen : null;
  const filtering = query.trim() !== "" || badge !== null;

  // A filter must look at every PR, not only the pages scrolled to so far.
  useEffect(() => {
    if (filtering && nextCursor && !error) void loadMore(role);
  }, [filtering, nextCursor, error, loadMore, role]);

  const clear = () => {
    setQuery("");
    setChosen(null);
  };

  const state = syncing && !refreshing ? " · Updating…" : syncFailed && !error ? " · Could not check GitHub" : "";

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      {USE_SAMPLE_DATA && (
        <Text style={[styles.banner, { backgroundColor: theme.notice, color: theme.onNotice }]}>Sample data. These are not your pull requests.</Text>
      )}
      {items === null && error ? (
        <View style={styles.center}>
          <Text accessibilityRole="alert" style={[styles.body, { color: theme.muted }]}>
            {error}
          </Text>
          <Button label="Try again" onPress={() => retry(role)} />
        </View>
      ) : items === null ? (
        <View style={styles.list}>
          <Text style={[styles.synced, { color: theme.muted }]}>{words.loading} The first sync with GitHub can take a moment.</Text>
          <Skeleton label={words.loading} />
        </View>
      ) : (
        <SectionList
          sections={groupInbox(filterPrs(items, query, badge), role)}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          renderSectionHeader={({ section }) => <SectionTitle count={section.data.length}>{section.title}</SectionTitle>}
          keyExtractor={(pr) => pr.id}
          renderItem={({ item }) => <PrCard pr={item} now={now} openable={!USE_SAMPLE_DATA} />}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh(role)} tintColor={theme.accent} />}
          onEndReached={() => void loadMore(role)}
          ListHeaderComponent={
            <View style={styles.header}>
              {items.length > 0 && <FilterBar query={query} onQuery={setQuery} badges={badges} badge={badge} onBadge={setChosen} />}
              <LoadNote problem={error} loading={syncing} now={now} onRetry={() => retry(role)} />
              {syncedAt && (
                <Text style={[styles.synced, { color: theme.muted }]}>
                  Synced {timeAgo(syncedAt, now)}
                  {state}
                </Text>
              )}
            </View>
          }
          ListEmptyComponent={
            <View style={styles.center}>
              {filtering ? (
                <>
                  <Text style={[styles.body, { color: theme.muted }]}>{nextCursor && !error ? "Looking through the rest…" : "No pull requests match."}</Text>
                  <TextButton label="Clear the filter" onPress={clear} />
                </>
              ) : (
                <>
                  <Text accessibilityRole="header" style={[text.strong, { color: theme.text }]}>
                    {words.empty}
                  </Text>
                  <Text style={[styles.body, { color: theme.muted }]}>{words.explain}</Text>
                  <Text style={[styles.body, { color: theme.muted }]}>{words.next}</Text>
                  <Button kind="quiet" icon="repo" label={words.action} onPress={() => router.navigate("/projects")} />
                </>
              )}
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  banner: { fontSize: 14, fontWeight: "600", textAlign: "center", padding: 10 },
  center: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  list: { flexGrow: 1, padding: 14, gap: 10 },
  header: { gap: 10 },
  synced: { fontSize: 13, paddingHorizontal: 4 },
  body: { fontSize: 16, textAlign: "center" },
});
