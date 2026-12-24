import { useFocusEffect } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, RefreshControl, StyleSheet, Text, View } from "react-native";

import { useAgent } from "../../../agent";
import { AgentMark } from "../../../AgentMark";
import { Button } from "../../../Button";
import { go } from "../../../go";
import { ActivityRow } from "../../../inbox/ActivityRow";
import { AskBox } from "../../../inbox/AskBox";
import { filterChats, greeting } from "../../../inbox/chats";
import { byDay, weekStats } from "../../../inbox/history";
import { timeAgo } from "../../../inbox/logic";
import { SearchBox } from "../../../inbox/SearchBox";
import type { HistoryFilter, RunHistory, RunLine } from "../../../inbox/types";
import { useSharedActivity } from "../../../inbox/useActivity";
import { useLogin } from "../../../inbox/useLogin";
import { PageList, Screen } from "../../../page";
import { Chip } from "../../../Segmented";
import { entriesOf, type Entry, matchesTeam } from "../../../team/team";
import { TeamCard } from "../../../team/TeamCard";
import { useTheme } from "../../../theme";
import { SectionTitle, text } from "../../../ui";

interface Section {
  key: string;
  title: string;
  count?: number;
  data: Entry[];
}

const FILTERS: { value: HistoryFilter | null; label: string }[] = [
  { value: null, label: "Everything" },
  { value: "changes", label: "Changes" },
  { value: "questions", label: "Questions" },
];
const NOTHING: Record<HistoryFilter, string> = { changes: "No finished changes yet.", questions: "No answered questions yet." };

const clock = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** Ask Claude about any pull request or issue, and find every chat with it again. */
export default function ClaudeScreen() {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const { waiting, working, teams, week, items, more, loaded, filter, error, refreshing, loadingMore, now, show, load, refresh, choose, loadMore } = useSharedActivity();
  const login = useLogin();
  const [query, setQuery] = useState("");
  useFocusEffect(show);

  const searching = query.trim() !== "";
  // A search looks at every chat, not only the ones scrolled to so far.
  useEffect(() => {
    if (searching && more && !loadingMore && !error) void loadMore();
  });

  const entries = entriesOf({ waiting, working, items: items ?? [], more, filter }, teams);
  const [waits, works, ended] = [entries.waits, entries.works, items === null ? [] : entries.ended].map((list) => list.filter((entry) => (entry.team ? matchesTeam(entry.team, query) : filterChats([entry.chat], query).length > 0)));
  // Claude is set up there, and the user probably goes on with it.
  const newest = [...waiting, ...working, ...(items ?? [])].reduce<RunLine | undefined>((a, b) => (a && Date.parse(a.createdAt) >= Date.parse(b.createdAt) ? a : b), undefined);
  const empty = loaded && waiting.length + working.length + teams.length === 0 && items?.length === 0 && filter === null;
  const sections: Section[] = [
    ...(works.length > 0 ? [{ key: "working", title: "Working now", count: works.length, data: works }] : []),
    ...(waits.length > 0 ? [{ key: "waiting", title: "Waiting for you", count: waits.length, data: waits }] : []),
    ...(empty || !loaded ? [] : [{ key: "earlier", title: "Chats", data: [] }]),
    ...byDay(ended, now, (entry) => entry.at).map((day) => ({ key: day.title, ...day })),
  ];

  return (
    <Screen>
      <PageList
        contentContainerStyle={styles.list}
        sections={sections}
        stickySectionHeadersEnabled={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        keyExtractor={(entry) => entry.key}
        renderItem={({ item, section }) => {
          const when = section.key === "waiting" || section.key === "working" ? timeAgo(item.at, now) : clock(item.at);
          return item.team ? <TeamCard team={item.team} when={when} waits={section.key === "waiting"} /> : <ActivityRow chat={item.chat} when={when} />;
        }}
        renderSectionHeader={({ section }) =>
          section.key === "earlier" ? (
            <View style={styles.search}>
              <SectionTitle>Chats</SectionTitle>
              <SearchBox value={query} onChange={setQuery} placeholder="Search your chats" />
              <Filters value={filter} onChange={choose} />
              {items === null && !error && <ActivityIndicator style={styles.loading} color={theme.accent} accessibilityLabel="Loading" />}
              {searching && !loadingMore && waits.length + works.length + ended.length === 0 && <Text style={[text.small, styles.note, { color: theme.muted }]}>No chat matches.</Text>}
              {!searching && items?.length === 0 && <Text style={[text.small, styles.note, { color: theme.muted }]}>{filter ? NOTHING[filter] : "Nothing else yet."}</Text>}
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
            <View style={styles.hello}>
              <AgentMark state={working.length > 0 ? "working" : "idle"} size={32} />
              <Text style={[styles.greeting, { color: theme.agent }]}>{greeting(new Date(now).getHours(), login)}</Text>
            </View>
            <AskBox
              recent={newest?.prId}
              onStarted={(run) => {
                void load();
                go({ pathname: "/run/[id]", params: { id: run.id } });
              }}
              onTeam={(team) => {
                void load();
                go({ pathname: "/team/[id]", params: { id: team.id } });
              }}
            />
            {error && (
              <View>
                <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
                  {error}
                </Text>
                {!loaded && <Button kind="quiet" label="Try again" onPress={() => void load()} />}
              </View>
            )}
            {!loaded && !error && <ActivityIndicator style={styles.loading} color={theme.agent} accessibilityLabel="Loading your chats" />}
            <Week week={week} />
          </View>
        }
        ListEmptyComponent={
          empty ? (
            <View style={styles.center}>
              <Text accessibilityRole="header" style={[text.strong, { color: theme.text }]}>
                No chats yet
              </Text>
              <Text style={[text.body, styles.middle, { color: theme.muted }]}>Write above, or tap one of the ideas. What {ai} answers and changes stays here.</Text>
            </View>
          ) : undefined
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
  return <Text style={[text.small, styles.week, { color: theme.muted }]}>Last 7 days: {stats.map(({ count, label }) => `${count} ${label}`).join(", ")}</Text>;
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
  header: { gap: 12 },
  search: { gap: 6 },
  hello: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 4 },
  greeting: { flex: 1, fontSize: 22, lineHeight: 28, fontWeight: "600", letterSpacing: -0.3 },
  week: { paddingHorizontal: 6 },
  filters: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 2 },
  loading: { marginTop: 24 },
  note: { paddingTop: 14, paddingHorizontal: 4 },
  day: { fontWeight: "600", paddingTop: 8, paddingHorizontal: 4 },
});
