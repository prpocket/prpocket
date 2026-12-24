import { router, useFocusEffect } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";

import { Button } from "../Button";
import { go } from "../go";
import { PageList, PageScroll, Screen } from "../page";
import { useTheme } from "../theme";
import { Avatar, Card, Icon, type IconName, Mark, SectionTitle, text, TextButton } from "../ui";
import { AskSheet } from "./AskSheet";
import { countOf } from "./board";
import { DemoNote } from "./DemoNote";
import { FilterBar } from "./FilterBar";
import { LoadNote } from "./LoadNote";
import { type Attachment, filterPrs, groupInbox, presentBadges, timeAgo } from "./logic";
import { PlanCard } from "./PlanCard";
import { PrCard } from "./PrCard";
import { knownNow } from "./remember";
import { Skeleton } from "./Skeleton";
import { groupComments } from "./review";
import type { Badge, PrDetail, Role } from "./types";
import { useSharedActivity } from "./useActivity";
import { useSharedInbox } from "./useInbox";

const WORDS: Record<Role, { icon: IconName; loading: string; empty: string; explain: string; next: string; action: string }> = {
  author: {
    icon: "git-pull-request",
    loading: "Loading your pull requests.",
    empty: "No open pull requests",
    explain: "Pull requests you open on public GitHub projects appear here, with what each one needs from you.",
    next: "Want to start one? Add a project, look at its issues, and pick one that is free to take.",
    action: "Find something to work on",
  },
  reviewer: {
    icon: "eye",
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
  const { working, load: loadActivity } = useSharedActivity();
  /** A step of the plan that the user wants to put in their own words. */
  const [editing, setEditing] = useState<{ pr: PrDetail; words: string; attached: Attachment[] } | null>(null);
  const started = () => {
    setEditing(null);
    open(role);
    void loadActivity();
  };
  const words = WORDS[role];

  // Also on the way back from a pull request, which may have changed there.
  useFocusEffect(useCallback(() => open(role), [open, role]));

  // The list doesn't follow Claude by itself, and a finished change is the next thing to do.
  const busy = working.length;
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (busy < wasBusy.current) retry(role);
    wasBusy.current = busy;
  }, [busy, retry, role]);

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
    <Screen>
      {items === null && error ? (
        <View style={styles.center}>
          <Mark icon="alert" {...theme.badge.ci_waiting} />
          <Text accessibilityRole="alert" style={[styles.body, { color: theme.muted }]}>
            {error}
          </Text>
          <Button label="Try again" onPress={() => retry(role)} />
        </View>
      ) : items === null ? (
        <PageScroll contentContainerStyle={styles.list}>
          <Text style={[styles.synced, { color: theme.muted }]}>{words.loading} The first sync with GitHub can take a moment.</Text>
          <Skeleton label={words.loading} />
        </PageScroll>
      ) : (
        <PageList
          sections={groupInbox(filterPrs(items, query, badge), role)}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          renderSectionHeader={({ section }) => <SectionTitle count={section.data.length}>{section.title}</SectionTitle>}
          keyExtractor={(pr) => pr.id}
          renderItem={({ item }) => <PrCard pr={item} now={now} />}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh(role)} tintColor={theme.accent} />}
          onEndReached={() => void loadMore(role)}
          ListHeaderComponent={
            <View style={styles.header}>
              <DemoNote />
              {role === "author" && items.length > 0 && !filtering && (
                <PlanCard items={items} now={now} onStarted={started} onEdit={(pr, { action }) => action?.kind === "ask" && setEditing({ pr, words: action.words, attached: action.attachments })} />
              )}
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
            filtering ? (
              <View style={styles.center}>
                <Mark icon="search" background={theme.raised} text={theme.muted} />
                <Text style={[styles.body, { color: theme.muted }]}>{nextCursor && !error ? "Looking through the rest…" : "No pull requests match."}</Text>
                <TextButton label="Clear the filter" onPress={clear} />
              </View>
            ) : (
              <Nothing role={role} />
            )
          }
        />
      )}
      {editing && (
        <AskSheet
          pr={editing.pr}
          conversations={groupComments(editing.pr.threads)}
          now={now}
          words={editing.words}
          attached={editing.attached}
          onWords={(words) => setEditing((at) => at && { ...at, words })}
          onAttached={(attached) => setEditing((at) => at && { ...at, attached })}
          onClose={() => setEditing(null)}
          onStarted={started}
          onTeam={({ id }) => {
            setEditing(null);
            go({ pathname: "/team/[id]", params: { id } });
          }}
        />
      )}
    </Screen>
  );
}

const MOST_PROJECTS = 3;

/** An empty list says what belongs in it, and leads to where there is something to do. */
function Nothing({ role }: { role: Role }) {
  const theme = useTheme();
  const words = WORDS[role];
  const busy = role === "reviewer" ? (knownNow().saved.projects?.items ?? []).filter((p) => p.openPulls) : [];
  return (
    <Card>
      <Mark icon={words.icon} background={theme.accentSoft} text={theme.accent} />
      <Text accessibilityRole="header" style={[text.strong, { color: theme.text }]}>
        {words.empty}
      </Text>
      <Text style={[text.small, { color: theme.muted }]}>{words.explain}</Text>
      {busy.length > 0 ? (
        <>
          <Text style={[text.small, { color: theme.muted }]}>Your projects have more to look at:</Text>
          {busy.slice(0, MOST_PROJECTS).map(({ owner, repo, openPulls = 0 }) => (
            <Pressable
              key={`${owner}/${repo}`}
              accessibilityRole="button"
              accessibilityLabel={`${owner}/${repo}, ${countOf(openPulls, "open pull request")}`}
              onPress={() => go({ pathname: "/project/[owner]/[repo]", params: { owner, repo } })}
              style={({ pressed }) => [styles.project, { opacity: pressed ? 0.5 : 1 }]}
            >
              <Avatar login={owner} size={28} />
              <View style={styles.grow}>
                <Text numberOfLines={1} style={[text.strong, { color: theme.text }]}>
                  {repo}
                </Text>
                <Text style={[text.small, { color: theme.muted }]}>{countOf(openPulls, "open pull request")}</Text>
              </View>
              <Icon name="chevron-right" color={theme.muted} />
            </Pressable>
          ))}
        </>
      ) : (
        <>
          <Text style={[text.small, { color: theme.muted }]}>{words.next}</Text>
          <Button icon="repo" label={words.action} onPress={() => router.navigate("/projects")} />
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  project: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  grow: { flex: 1 },
  center: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  list: { flexGrow: 1, padding: 14, gap: 10 },
  header: { gap: 10 },
  synced: { fontSize: 13, paddingHorizontal: 4 },
  body: { fontSize: 16, textAlign: "center" },
});
