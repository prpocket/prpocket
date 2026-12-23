import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { AccessibilityInfo, Alert, RefreshControl, StyleSheet, Text, View } from "react-native";

import { Button } from "../Button";
import { go } from "../go";
import { PageList, PageScroll, Screen } from "../page";
import { Segmented } from "../Segmented";
import { useTheme } from "../theme";
import { openLink, text, TextButton } from "../ui";
import { DemoNote } from "./DemoNote";
import { byDay } from "./history";
import { LoadNote } from "./LoadNote";
import { type NewsFilter, shownNews } from "./news";
import { NewsRow } from "./NewsRow";
import { NewsSwipe } from "./NewsSwipe";
import { Skeleton } from "./Skeleton";
import type { NewsItem, NewsMark } from "./types";
import { useSharedInbox } from "./useInbox";
import { loadMoreNews, loadNews, markNews, useNews } from "./useNews";

/** On GitHub, for a pull request that the app has no page for any more. */
const addressOf = ({ about }: NewsItem): string | null =>
  about?.number === undefined ? null : `https://github.com/${encodeURIComponent(about.owner)}/${encodeURIComponent(about.repo)}/pull/${about.number}`;

function open(item: NewsItem): void {
  const address = item.open === false && !item.runId ? addressOf(item) : null;
  if (item.teamId) go({ pathname: "/team/[id]", params: { id: item.teamId } });
  else if (item.runId) go({ pathname: "/run/[id]", params: { id: item.runId } });
  else if (address) openLink(address);
  else go({ pathname: "/pr/[id]", params: { id: item.prId } });
}

/** Everything that happened, newest first, until the user clears it. */
export function NewsList() {
  const theme = useTheme();
  const { known, state } = useNews();
  const { now, refreshing, refresh, syncing, syncFailed } = useSharedInbox();
  const [filter, setFilter] = useState<NewsFilter>("all");
  const { items, more } = shownNews(state, filter);
  const { count, loading, problem } = state;

  const load = useCallback(() => void loadNews(known, filter), [known, filter]);
  useFocusEffect(load);

  const mark = useCallback(
    async (change: NewsMark) => {
      const refused = await markNews(known, change);
      if (refused) Alert.alert("Could not change your inbox", refused instanceof Error ? refused.message : "Something went wrong.");
    },
    [known],
  );
  const done = useCallback(
    (id: string) => {
      AccessibilityInfo.announceForAccessibility("Cleared");
      void mark({ ids: [id], as: "done" });
    },
    [mark],
  );
  const read = (id: string, on: boolean) => void mark({ ids: [id], as: on ? "read" : "unread" });
  const visit = (item: NewsItem) => {
    // Its page says when the server can't be reached.
    if (!item.read) void markNews(known, { ids: [item.id], as: "read" });
    open(item);
  };

  if (items === null) {
    return (
      <Screen>
        {problem && !loading ? (
          <View style={styles.center}>
            <Text accessibilityRole="alert" style={[text.body, styles.middle, { color: theme.muted }]}>
              {problem}
            </Text>
            <Button label="Try again" onPress={load} />
          </View>
        ) : (
          <PageScroll contentContainerStyle={styles.list}>
            <Skeleton label="Loading your inbox" />
          </PageScroll>
        )}
      </Screen>
    );
  }
  const newest = items[0]?.at;
  const checking = syncing && !refreshing ? "Checking GitHub…" : syncFailed ? "GitHub could not be checked, so something new may be missing." : null;
  return (
    <Screen>
      <PageList
        contentContainerStyle={styles.list}
        sections={byDay(items, now, (item) => item.at)}
        stickySectionHeadersEnabled={false}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <NewsSwipe id={item.id} onClear={done}>
            <NewsRow item={item} now={now} onOpen={visit} onRead={read} onDone={done} />
          </NewsSwipe>
        )}
        renderSectionHeader={({ section }) => (
          <Text accessibilityRole="header" style={[text.small, styles.day, { color: theme.muted }]}>
            {section.title}
          </Text>
        )}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh("author")} tintColor={theme.accent} />}
        onEndReached={() => void loadMoreNews(known, filter)}
        ListHeaderComponent={
          <View style={styles.header}>
            <DemoNote />
            <Segmented
              label="Show"
              value={filter}
              onChange={setFilter}
              options={[
                { key: "all", label: "All" },
                { key: "unread", label: count > 0 ? `Unread (${count})` : "Unread" },
              ]}
            />
            <LoadNote problem={problem} loading={loading} now={now} onRetry={load} />
            {(checking || count > 0) && (
              <View style={styles.row}>
                <Text style={[text.small, styles.grow, { color: theme.muted }]}>{checking}</Text>
                {count > 0 && newest && <TextButton icon="checklist" label="Mark all as read" onPress={() => void mark({ until: newest, as: "read" })} />}
              </View>
            )}
          </View>
        }
        ListEmptyComponent={more ? undefined : <Nothing filter={filter} onAll={() => setFilter("all")} />}
        ListFooterComponent={more ? <Button kind="quiet" label="Show older" busy={loading} onPress={() => void loadMoreNews(known, filter)} /> : undefined}
      />
    </Screen>
  );
}

function Nothing({ filter, onAll }: { filter: NewsFilter; onAll: () => void }) {
  const theme = useTheme();
  return (
    <View style={styles.center}>
      <Text accessibilityRole="header" style={[text.strong, { color: theme.text }]}>
        {filter === "unread" ? "You have read everything" : "Nothing new"}
      </Text>
      {filter === "unread" ? (
        <TextButton label="Show all" onPress={onAll} />
      ) : (
        <Text style={[text.body, styles.middle, { color: theme.muted }]}>
          When someone comments on your pull request, asks for your review, a check fails or your AI finishes, it appears here.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  middle: { textAlign: "center" },
  list: { flexGrow: 1, padding: 14, gap: 10 },
  header: { gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, paddingHorizontal: 4 },
  grow: { flex: 1 },
  day: { fontWeight: "600", paddingTop: 8, paddingHorizontal: 4 },
});
