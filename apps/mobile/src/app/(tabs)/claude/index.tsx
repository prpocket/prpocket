import { useFocusEffect } from "expo-router";
import { ActivityIndicator, RefreshControl, StyleSheet, Text, View } from "react-native";

import { Button } from "../../../Button";
import { ActivityRow } from "../../../inbox/ActivityRow";
import { byDay, weekStats } from "../../../inbox/history";
import { timeAgo } from "../../../inbox/logic";
import type { HistoryFilter, RunHistory, RunLine } from "../../../inbox/types";
import { useSharedActivity } from "../../../inbox/useActivity";
import { PageList, Screen } from "../../../page";
import { Chip } from "../../../Segmented";
import { useTheme } from "../../../theme";
import { Card, SectionTitle, text } from "../../../ui";

interface Section {
  key: string;
  title: string;
  count?: number;
  data: RunLine[];
}

const FILTERS: { value: HistoryFilter | null; label: string }[] = [
  { value: null, label: "Everything" },
  { value: "changes", label: "Changes" },
  { value: "questions", label: "Questions" },
];
const NOTHING: Record<HistoryFilter, string> = { changes: "No finished changes yet.", questions: "No answered questions yet." };

const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** Everything Claude did for the user, with what still needs them on top. */
export default function ClaudeScreen() {
  const theme = useTheme();
  const { waiting, working, week, items, more, loaded, filter, error, refreshing, loadingMore, now, show, load, refresh, choose, loadMore } = useSharedActivity();
  useFocusEffect(show);

  if (!loaded) {
    return (
      <Screen>
        <View style={styles.center}>
          {error ? (
            <>
              <Text accessibilityRole="alert" style={[text.body, styles.middle, { color: theme.danger }]}>
                {error}
              </Text>
              <Button label="Try again" onPress={() => void load()} />
            </>
          ) : (
            <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading what Claude did" />
          )}
        </View>
      </Screen>
    );
  }

  const empty = waiting.length + working.length === 0 && items?.length === 0 && filter === null;
  const sections: Section[] = [
    ...(waiting.length > 0 ? [{ key: "waiting", title: "Waiting for you", count: waiting.length, data: waiting }] : []),
    ...(working.length > 0 ? [{ key: "working", title: "Working now", count: working.length, data: working }] : []),
    ...(empty ? [] : [{ key: "earlier", title: "Earlier", data: [] }]),
    ...byDay(items ?? [], now).map((day) => ({ key: day.title, ...day })),
  ];

  return (
    <Screen>
      <PageList
        contentContainerStyle={styles.list}
        sections={sections}
        stickySectionHeadersEnabled={false}
        keyExtractor={(run) => run.id}
        renderItem={({ item, section }) => <ActivityRow run={item} when={section.key === "waiting" || section.key === "working" ? timeAgo(item.createdAt, now) : clock(item.createdAt)} />}
        renderSectionHeader={({ section }) =>
          section.key === "earlier" ? (
            <View>
              <SectionTitle>Earlier</SectionTitle>
              <Filters value={filter} onChange={choose} />
              {items === null && !error && <ActivityIndicator style={styles.loading} color={theme.accent} accessibilityLabel="Loading" />}
              {items?.length === 0 && <Text style={[text.small, styles.note, { color: theme.muted }]}>{filter ? NOTHING[filter] : "Nothing else yet."}</Text>}
            </View>
          ) : section.key === "waiting" || section.key === "working" ? (
            <SectionTitle count={section.count}>{section.title}</SectionTitle>
          ) : (
            <Text accessibilityRole="header" style={[text.small, styles.day, { color: theme.muted }]}>
              {section.title}
            </Text>
          )
        }
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={theme.accent} />}
        ListHeaderComponent={
          <View style={styles.header}>
            {error && (
              <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
                {error}
              </Text>
            )}
            <Week week={week} />
          </View>
        }
        ListEmptyComponent={
          <View style={styles.center}>
            <Text accessibilityRole="header" style={[text.strong, { color: theme.text }]}>
              Nothing here yet
            </Text>
            <Text style={[text.body, styles.middle, { color: theme.muted }]}>Open one of your pull requests or an issue and ask Claude for something. What it does shows up here.</Text>
          </View>
        }
        ListFooterComponent={more ? <Button kind="quiet" label="Show older" busy={loadingMore} onPress={() => void loadMore()} /> : undefined}
      />
    </Screen>
  );
}

function Week({ week }: { week: RunHistory["week"] }) {
  const theme = useTheme();
  const stats = weekStats(week);
  if (!stats) return null;
  return (
    <Card>
      <Text accessibilityRole="header" style={[text.small, { color: theme.muted, fontWeight: "600" }]}>
        Last 7 days
      </Text>
      <View style={styles.stats}>
        {stats.map(({ count, label }) => (
          <View key={label} accessible accessibilityLabel={`${count} ${label}`} style={styles.stat}>
            <Text style={[text.title, { color: theme.text }]}>{count}</Text>
            <Text style={[text.small, { color: theme.muted }]}>{label}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

function Filters({ value, onChange }: { value: HistoryFilter | null; onChange: (value: HistoryFilter | null) => void }) {
  return (
    <View style={styles.filters}>
      {FILTERS.map((each) => (
        <Chip key={each.label} label={each.label} on={each.value === value} onPress={() => onChange(each.value)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  middle: { textAlign: "center" },
  list: { flexGrow: 1, padding: 14, gap: 10, paddingBottom: 28 },
  header: { gap: 10 },
  stats: { flexDirection: "row", gap: 12 },
  stat: { flex: 1 },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 2 },
  loading: { marginTop: 24 },
  note: { paddingTop: 14, paddingHorizontal: 4 },
  day: { fontWeight: "600", paddingTop: 8, paddingHorizontal: 4 },
});
