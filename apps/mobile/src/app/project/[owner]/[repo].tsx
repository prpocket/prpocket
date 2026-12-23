import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../../../auth/AuthProvider";
import { Button } from "../../../Button";
import { addIssues, addPage, countOf, FILTERS, groupIssues, groupPulls, ISSUE_FILTERS, type PullFilter, searchBoard, sizeOf, usefulFilters, waitingLongest } from "../../../inbox/board";
import { BoardRow } from "../../../inbox/BoardRow";
import { ApiError } from "../../../inbox/http";
import { JiraSheet } from "../../../inbox/JiraSheet";
import { timeAgo } from "../../../inbox/logic";
import { SearchBox } from "../../../inbox/SearchBox";
import { prSource } from "../../../inbox/source";
import { TicketList } from "../../../inbox/TicketList";
import type { Board, BoardIssue, BoardPull, IssueFilter, IssuePage } from "../../../inbox/types";
import { useTickets } from "../../../inbox/useTickets";
import { PageList, Screen } from "../../../page";
import { Chip, Segmented } from "../../../Segmented";
import { useTheme } from "../../../theme";
import { Icon, openLink, SectionTitle, text, TextButton } from "../../../ui";

type Row = { kind: "pull"; pull: BoardPull } | { kind: "issue"; issue: BoardIssue };

/** Everything open in one project, by whose turn it is. */
export default function ProjectScreen() {
  const theme = useTheme();
  const { signOut } = useAuth();
  const { owner, repo } = useLocalSearchParams<{ owner: string; repo: string }>();
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<"refresh" | "more" | "filter" | "remove" | null>(null);
  const [opening, setOpening] = useState<number | null>(null);
  const [chosenTab, setTab] = useState<"pulls" | "issues" | "tickets">("pulls");
  const [query, setQuery] = useState("");
  const tickets = useTickets({ owner, repo });
  const [connecting, setConnecting] = useState(false);
  const [chosen, setChosen] = useState<PullFilter | null>(null);
  const [wanted, setWanted] = useState<IssueFilter | null>(null);
  // Issues beyond the board's own, or those that fit the filter.
  const [found, setFound] = useState<IssuePage | null>(null);
  // Only the newest load may change the board, so an old next page never lands on a fresh one.
  const turn = useRef(0);
  const paged = useRef(false);
  const issueTurn = useRef(0);

  const messageOf = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      return e instanceof Error ? e.message : "Something went wrong.";
    },
    [signOut],
  );
  const load = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const next = await prSource.getBoard({ owner, repo });
      if (mine !== turn.current) return;
      setBoard(next);
      setNow(Date.now());
      setError(null);
    } catch (e) {
      if (mine === turn.current) setError(messageOf(e));
    }
  }, [owner, repo, messageOf]);
  // Also on the way back from a pull request, which may have changed there. Not once more pages are open: that would lose the user's place.
  useFocusEffect(
    useCallback(() => {
      if (!paged.current) void load();
    }, [load]),
  );

  /** Null when a newer choice overtook it. */
  const readIssues = async (filter: IssueFilter | null, after?: string): Promise<IssuePage | null> => {
    const mine = ++issueTurn.current;
    try {
      const page = await prSource.listIssues({ owner, repo }, { ...(after ? { after } : {}), ...(filter ? { filter } : {}) });
      if (mine === issueTurn.current) setError(null);
      return mine === issueTurn.current ? page : null;
    } catch (e) {
      if (mine === issueTurn.current) setError(messageOf(e));
      return null;
    }
  };
  const chooseIssues = async (filter: IssueFilter | null) => {
    setWanted(filter);
    setFound(null);
    if (!filter) {
      issueTurn.current++;
      setBusy(null);
      return;
    }
    setBusy("filter");
    const page = await readIssues(filter);
    if (page) setFound(page);
    setBusy((now) => (now === "filter" ? null : now));
  };
  const refresh = async () => {
    paged.current = false;
    setBusy("refresh");
    const mine = issueTurn.current;
    // Jira may be slow, and has its own place on the screen.
    void tickets.reload();
    const [, page] = await Promise.all([load(), wanted ? readIssues(wanted) : null]);
    // A filter chosen meanwhile has its own list.
    if (page || (!wanted && mine === issueTurn.current)) setFound(page);
    setBusy((now) => (now === "refresh" ? null : now));
  };
  const moreIssues = async (shown: IssuePage) => {
    setBusy("more");
    const page = await readIssues(wanted, shown.next);
    if (page) {
      paged.current = true;
      setFound(addIssues(shown, page));
    }
    // Choosing a filter meanwhile has its own spinner.
    setBusy((now) => (now === "more" ? null : now));
  };
  const more = async () => {
    if (!board?.next) return;
    const mine = turn.current;
    setBusy("more");
    try {
      const page = await prSource.getBoard({ owner, repo }, board.next);
      if (mine === turn.current) {
        paged.current = true;
        setBoard(addPage(board, page));
      }
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
    setBusy(null);
  };
  const openRow = async (kind: Row["kind"], number: number) => {
    setOpening(number);
    try {
      const { id } = await (kind === "pull" ? prSource.openPull : prSource.openIssue)({ owner, repo }, number);
      router.push(kind === "pull" ? { pathname: "/pr/[id]", params: { id } } : { pathname: "/issue/[id]", params: { id } });
    } catch (e) {
      Alert.alert("Could not open it", messageOf(e));
    }
    setOpening(null);
  };
  const remove = async () => {
    setBusy("remove");
    try {
      await prSource.removeProject({ owner, repo });
      router.back();
    } catch (e) {
      Alert.alert("Could not remove it", messageOf(e));
      setBusy(null);
    }
  };
  const confirmRemove = () =>
    Alert.alert(`Remove ${repo} from your projects?`, "Nothing on GitHub changes. You can add it again.", [
      { text: "Cancel", style: "cancel" },
      { text: "Remove", style: "destructive", onPress: () => void remove() },
    ]);

  // With nothing in GitHub's issues, the Jira takes their place.
  const onlyJira = tickets.hasJira && board?.totalIssues === 0;
  const tab = chosenTab === "issues" && onlyJira ? "tickets" : chosenTab === "tickets" && !tickets.hasJira ? "issues" : chosenTab;
  const filters = usefulFilters(board?.pulls ?? []);
  const filter = chosen && filters.includes(chosen) ? chosen : null;
  // Until a filter's own list is here, nothing of the full one is shown under it.
  const shown: IssuePage = found ?? (wanted || !board ? { total: 0, issues: [] } : { total: board.totalIssues, issues: board.issues, next: board.nextIssues });
  const late = board && waitingLongest(board.pulls, !board.next, now);
  const sections: { title: string; data: Row[] }[] =
    tab === "pulls"
      ? groupPulls(searchBoard(board?.pulls ?? [], query), filter).map(({ title, data }) => ({ title, data: data.map((pull) => ({ kind: "pull", pull })) }))
      : tab === "tickets"
        ? []
        : groupIssues(searchBoard(shown.issues, query), wanted).map(({ title, data }) => ({ title, data: data.map((issue) => ({ kind: "issue", issue })) }));

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: repo,
          headerRight: () => (
            <Pressable accessibilityRole="link" accessibilityLabel="Open the project on GitHub" hitSlop={12} onPress={() => openLink(`https://github.com/${owner}/${repo}`)} style={styles.headerIcon}>
              <Icon name="mark-github" size={22} color={theme.accent} />
            </Pressable>
          ),
        }}
      />
      {!board ? (
        <View style={styles.center}>
          {error ? (
            <>
              <Text accessibilityRole="alert" style={[text.body, styles.middle, { color: theme.danger }]}>
                {error}
              </Text>
              <Button label="Try again" onPress={() => void load()} />
              <TextButton icon="trash" color={theme.danger} label="Remove from my projects" onPress={confirmRemove} />
            </>
          ) : (
            <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading the project" />
          )}
        </View>
      ) : (
        <PageList
          sections={sections}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={busy === "refresh"} onRefresh={() => void refresh()} tintColor={theme.accent} />}
          keyExtractor={(row) => (row.kind === "pull" ? `p${row.pull.number}` : `i${row.issue.number}`)}
          renderSectionHeader={({ section }) => <SectionTitle count={section.data.length}>{section.title}</SectionTitle>}
          renderItem={({ item }) =>
            item.kind === "pull" ? (
              <BoardRow
                {...item.pull}
                when={timeAgo(item.pull.since, now)}
                hint="Opens the pull request"
                busy={opening === item.pull.number}
                facts={[
                  { icon: "info", text: item.pull.why },
                  { icon: "file-diff", text: sizeOf(item.pull) },
                  ...(item.pull.firstTime ? [{ icon: "star" as const, text: "First contribution", strong: true }] : []),
                ]}
                onPress={() => opening === null && void openRow("pull", item.pull.number)}
              />
            ) : (
              <BoardRow
                {...item.issue}
                when={timeAgo(item.issue.createdAt, now)}
                hint="Opens the issue"
                busy={opening === item.issue.number}
                facts={[
                  { icon: "comment", text: countOf(item.issue.comments, "comment") },
                  item.issue.hasPull
                    ? { icon: "git-pull-request", text: "Has a pull request" }
                    : item.issue.assigned
                      ? { icon: "person", text: "Assigned" }
                      : { icon: "person", text: "Free to take", strong: true },
                ]}
                onPress={() => opening === null && void openRow("issue", item.issue.number)}
              />
            )
          }
          ListHeaderComponent={
            <View style={styles.header}>
              <Segmented
                options={[
                  { key: "pulls" as const, label: `${tickets.hasJira && !onlyJira ? "PRs" : "Pull requests"} ${board.totalPulls}` },
                  ...(onlyJira ? [] : [{ key: "issues" as const, label: `Issues ${board.totalIssues}` }]),
                  ...(tickets.hasJira ? [{ key: "tickets" as const, label: onlyJira ? "Jira tickets" : "Jira" }] : []),
                ]}
                value={tab}
                onChange={setTab}
              />
              {tab === "pulls" && late && (
                <View style={[styles.late, { backgroundColor: theme.notice }]}>
                  <Icon name="hourglass" color={theme.onNotice} />
                  <Text style={[text.small, styles.grow, { color: theme.onNotice }]}>{late}</Text>
                </View>
              )}
              {(tab === "pulls" ? board.totalPulls : tab === "issues" ? board.totalIssues : 0) > 0 && <SearchBox value={query} onChange={setQuery} placeholder="Title, author or number" />}
              {tab === "pulls" && filters.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                  {filters.map((each) => (
                    <Chip key={each} label={FILTERS[each].label} on={each === filter} onPress={() => setChosen(each === filter ? null : each)} />
                  ))}
                </ScrollView>
              )}
              {tab === "issues" && board.totalIssues > 0 && (
                <View style={[styles.chips, styles.wrap]}>
                  {(Object.keys(ISSUE_FILTERS) as IssueFilter[]).map((each) => (
                    <Chip key={each} label={ISSUE_FILTERS[each]} on={each === wanted} onPress={() => void chooseIssues(each === wanted ? null : each)} />
                  ))}
                </View>
              )}
              {error && (
                <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
                  {error}
                </Text>
              )}
            </View>
          }
          ListEmptyComponent={
            tab === "tickets" ? (
              <TicketList project={{ owner, repo }} tickets={tickets} pulls={board.pulls} now={now} onChangeJira={() => setConnecting(true)} />
            ) : tab === "issues" && busy === "filter" ? (
              <ActivityIndicator color={theme.accent} style={styles.none} accessibilityLabel="Loading the issues" />
            ) : (
              <Text style={[text.body, styles.middle, styles.none, { color: theme.muted }]}>
                {query.trim() ? "Nothing loaded here matches." : tab === "pulls" ? "No open pull requests." : !wanted ? "No open issues." : error ? "" : shown.next ? "None in the newest ones." : "None right now."}
              </Text>
            )
          }
          ListFooterComponent={
            <View style={styles.footer}>
              {tab === "pulls" && board.next && (
                <>
                  <Text style={[text.small, styles.middle, { color: theme.muted }]}>
                    Showing the {board.pulls.length} most recently updated of {board.totalPulls}.
                  </Text>
                  <Button kind="quiet" label="Load more" busy={busy === "more"} disabled={busy !== null} onPress={() => void more()} />
                </>
              )}
              {tab === "issues" && shown.next && (
                <>
                  <Text style={[text.small, styles.middle, { color: theme.muted }]}>
                    Looked at the {shown.issues.length} newest of {shown.total}.
                  </Text>
                  <Button kind="quiet" label="Load more" busy={busy === "more"} disabled={busy !== null} onPress={() => void moreIssues(shown)} />
                </>
              )}
              {tab === "issues" && tickets.page?.jira === null && (
                <View style={styles.remove}>
                  <TextButton icon="plug" label="Tickets in a Jira? Show them here" onPress={() => setConnecting(true)} />
                </View>
              )}
              <View style={styles.remove}>
                <TextButton icon="trash" color={theme.danger} label={busy === "remove" ? "Removing…" : "Remove from my projects"} disabled={busy !== null} onPress={confirmRemove} />
              </View>
            </View>
          }
        />
      )}
      {connecting && (
        <JiraSheet
          project={{ owner, repo }}
          connected={tickets.hasJira}
          onClose={() => setConnecting(false)}
          onChanged={() => {
            setConnecting(false);
            setTab("tickets");
            void tickets.reload();
          }}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  headerIcon: { paddingHorizontal: 8 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 18, padding: 24 },
  middle: { textAlign: "center" },
  none: { paddingVertical: 40 },
  list: { flexGrow: 1, padding: 14, gap: 10, paddingBottom: 28 },
  header: { gap: 8 },
  late: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 18, padding: 14 },
  grow: { flex: 1 },
  chips: { gap: 6 },
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  footer: { gap: 10, paddingTop: 10 },
  remove: { alignItems: "center", paddingTop: 14 },
});
