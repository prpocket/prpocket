import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import { go } from "../../../go";
import { useAuth } from "../../../auth/AuthProvider";
import { Button } from "../../../Button";
import { addIssues, addPage, countOf, FILTERS, groupIssues, groupPulls, ISSUE_FILTERS, type PullFilter, searchBoard, sizeOf, usefulFilters, waitingLongest, withoutGone } from "../../../inbox/board";
import { BoardRow } from "../../../inbox/BoardRow";
import { setGone, useGone } from "../../../inbox/gone";
import { ApiError } from "../../../inbox/http";
import { JiraSheet } from "../../../inbox/JiraSheet";
import { boardKey, isFresh, itemKey, pendingId } from "../../../inbox/known";
import { LoadNote } from "../../../inbox/LoadNote";
import { timeAgo } from "../../../inbox/logic";
import { OptionRow, Options } from "../../../inbox/OptionRow";
import { knownNow } from "../../../inbox/remember";
import { SearchBox } from "../../../inbox/SearchBox";
import { Skeleton } from "../../../inbox/Skeleton";
import { prSource } from "../../../inbox/source";
import { TicketList } from "../../../inbox/TicketList";
import type { Board, BoardIssue, BoardPull, IssueFilter, IssuePage } from "../../../inbox/types";
import { useTickets } from "../../../inbox/useTickets";
import { useMode } from "../../../mode";
import { firstPart } from "../../../modes";
import { PageList, PageScroll, Screen } from "../../../page";
import { Chip, Segmented } from "../../../Segmented";
import { useTheme } from "../../../theme";
import { Icon, openLink, SectionTitle, text, TextButton } from "../../../ui";

type Row = { kind: "pull"; pull: BoardPull } | { kind: "issue"; issue: BoardIssue };

/** Everything open in one project, by whose turn it is. Starts with what the user's mode is about. */
export default function ProjectScreen() {
  const theme = useTheme();
  const { signOut } = useAuth();
  const { owner, repo } = useLocalSearchParams<{ owner: string; repo: string }>();
  const [known] = useState(knownNow);
  const key = boardKey({ owner, repo });
  const [read, setBoard] = useState<Board | null>(() => known.boards.get(key)?.value ?? null);
  // What was closed on its own page leaves at once.
  const gone = useGone();
  const board = useMemo(() => read && withoutGone(read, gone), [read, gone]);
  /** When it was read. */
  const [at, setAt] = useState(() => known.boards.get(key)?.at);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<"refresh" | "more" | "filter" | "remove" | null>(null);
  const mode = useMode();
  const [pickedTab, setTab] = useState<"pulls" | "issues" | "tickets" | null>(null);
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
    const asked = Date.now();
    setLoading(true);
    try {
      const next = await prSource.getBoard({ owner, repo });
      if (mine !== turn.current) return;
      known.boards.set(key, next, asked);
      // It was opened again somewhere else.
      if (asked > known.wroteAt) for (const { number } of [...next.pulls, ...next.issues]) setGone(itemKey({ owner, repo }, number), false);
      setBoard(next);
      setAt(asked);
      setError(null);
    } catch (e) {
      if (mine !== turn.current) return;
      setError(messageOf(e));
    }
    setNow(Date.now());
    setLoading(false);
  }, [known, key, owner, repo, messageOf]);
  // Also on the way back from a pull request, which may have changed there. Not once more pages are open: that would lose the user's place.
  useFocusEffect(
    useCallback(() => {
      if (!paged.current && !isFresh(known.boards.get(key)?.at, known.wroteAt, Date.now())) void load();
    }, [known, key, load]),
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
  /** The page itself asks the server for its id, and shows what is known here meanwhile. */
  const openRow = (kind: Row["kind"], { number, title, author }: BoardPull | BoardIssue) => {
    const pending = pendingId({ owner, repo }, number);
    const id = known.ids.get(pending) ?? pending;
    known.glimpses.set(id, { owner, repo, number, title, author }, 0);
    go(kind === "pull" ? { pathname: "/pr/[id]", params: { id } } : { pathname: "/issue/[id]", params: { id } });
  };
  const remove = async () => {
    setBusy("remove");
    try {
      await prSource.removeProject({ owner, repo });
      setGone(key, true);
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
  const chosenTab = pickedTab ?? firstPart(mode, board?.totalIssues ?? 0, tickets.hasJira);
  const tab = chosenTab === "issues" && onlyJira ? "tickets" : chosenTab === "tickets" && !tickets.hasJira ? "issues" : chosenTab;
  const filters = usefulFilters(board?.pulls ?? []);
  const filter = chosen && filters.includes(chosen) ? chosen : null;
  // Until a filter's own list is here, nothing of the full one is shown under it.
  const shown: IssuePage = found ? { ...found, issues: found.issues.filter((issue) => !gone.has(itemKey({ owner, repo }, issue.number))) } : (wanted || !board ? { total: 0, issues: [] } : { total: board.totalIssues, issues: board.issues, next: board.nextIssues });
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
      {!board && error ? (
        <View style={styles.center}>
          <Text accessibilityRole="alert" style={[text.body, styles.middle, { color: theme.muted }]}>
            {error}
          </Text>
          <Button label="Try again" onPress={() => void load()} />
          <TextButton icon="trash" color={theme.danger} label="Remove from my projects" onPress={confirmRemove} />
        </View>
      ) : !board ? (
        <PageScroll contentContainerStyle={styles.list}>
          <View style={[styles.waiting, { backgroundColor: theme.raised }]} />
          <Skeleton label="Loading the project" cards={5} />
        </PageScroll>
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
                facts={[
                  { icon: "info", text: item.pull.why },
                  { icon: "file-diff", text: sizeOf(item.pull) },
                  ...(item.pull.firstTime ? [{ icon: "star" as const, text: "First contribution", strong: true }] : []),
                ]}
                onPress={() => openRow("pull", item.pull)}
              />
            ) : (
              <BoardRow
                {...item.issue}
                when={timeAgo(item.issue.createdAt, now)}
                hint="Opens the issue"
                facts={[
                  { icon: "comment", text: countOf(item.issue.comments, "comment") },
                  item.issue.hasPull
                    ? { icon: "git-pull-request", text: "Has a pull request" }
                    : item.issue.assigned
                      ? { icon: "person", text: "Assigned" }
                      : { icon: "person", text: "Free to take", strong: true },
                ]}
                onPress={() => openRow("issue", item.issue)}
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
              {mode === "maintaining" && tab === "pulls" && (
                <Options>
                  <OptionRow icon="log" label="What's new since the last release" onPress={() => go({ pathname: "/project/[owner]/[repo]/changes", params: { owner, repo } })} />
                </Options>
              )}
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
              <LoadNote problem={error} loading={loading && busy !== "refresh"} at={at} now={now} onRetry={() => void refresh()} />
            </View>
          }
          ListEmptyComponent={
            tab === "tickets" ? (
              <TicketList project={{ owner, repo }} tickets={tickets} pulls={board.pulls} now={now} onChangeJira={() => setConnecting(true)} />
            ) : tab === "issues" && busy === "filter" ? (
              <Skeleton label="Loading the issues" />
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
  late: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 22, padding: 14 },
  grow: { flex: 1 },
  waiting: { height: 52, borderRadius: 26 },
  chips: { gap: 6 },
  wrap: { flexDirection: "row", flexWrap: "wrap" },
  footer: { gap: 10, paddingTop: 10 },
  remove: { alignItems: "center", paddingTop: 14 },
});
