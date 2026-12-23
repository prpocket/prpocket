import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../Button";
import { AnswerSheet } from "../../inbox/AnswerSheet";
import { DockBar } from "../../inbox/DockBar";
import { ApiError } from "../../inbox/http";
import { ownPull, takenBy } from "../../inbox/issue";
import { IssueSheet } from "../../inbox/IssueSheet";
import { isFresh, parsePending } from "../../inbox/known";
import { LoadNote } from "../../inbox/LoadNote";
import { isActive, plainText, runLabel, timeAgo } from "../../inbox/logic";
import { LabelsSheet } from "../../inbox/LabelsSheet";
import { LongText } from "../../inbox/LongText";
import { PagePreview } from "../../inbox/PagePreview";
import { knownNow } from "../../inbox/remember";
import { prSource } from "../../inbox/source";
import type { IssueView, RunView } from "../../inbox/types";
import { useLogin } from "../../inbox/useLogin";
import { useTheme } from "../../theme";
import { Avatar, Card, Icon, openLink, SectionTitle, text, TextButton } from "../../ui";

/** One issue: read it, let Claude solve it in the user's fork, then open the pull request. */
export default function IssueScreen() {
  const params = useLocalSearchParams<{ id: string }>();
  const [known] = useState(knownNow);
  // Opened from a project it has a stand-in, until the server answers with the real one.
  const [id, setId] = useState(() => known.ids.get(params.id) ?? params.id);
  const theme = useTheme();
  const { signOut } = useAuth();
  const login = useLogin();
  // A copy from an earlier visit shows until the new one is here.
  const [issue, setIssue] = useState<IssueView | null>(() => known.issues.get(id)?.value ?? null);
  /** When it was read. */
  const [at, setAt] = useState(() => known.issues.get(id)?.at);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const [sheet, setSheet] = useState<"claude" | "answer" | "labels" | null>(null);
  const [draft, setDraft] = useState("");
  const [removing, setRemoving] = useState(false);
  const [opening, setOpening] = useState(false);

  const messageOf = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      return e instanceof Error ? e.message : "Something went wrong.";
    },
    [signOut],
  );
  const load = useCallback(async () => {
    setLoading(true);
    const asked = Date.now();
    try {
      const pending = parsePending(id);
      if (pending) {
        const opened = await prSource.openIssue(pending, pending.number);
        known.found(id, opened.id);
        // Loads again, by that id.
        return setId(opened.id);
      }
      const next = await prSource.getIssue(id);
      known.issues.set(id, next, asked);
      setIssue(next);
      setAt(asked);
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === "not_found") known.lose(id);
      setError(messageOf(e));
    } finally {
      setNow(Date.now());
      setLoading(false);
    }
  }, [known, id, messageOf]);
  // Also on the way back from Claude's run or from the setup.
  useFocusEffect(
    useCallback(() => {
      const seen = known.issues.get(id);
      const working = [seen?.value.latestRun, seen?.value.latestQuestion].some((run) => run && isActive(run.state));
      if (working || !isFresh(seen?.at, known.wroteAt, Date.now())) void load();
    }, [known, id, load]),
  );

  const openRun = (run: RunView) => router.push({ pathname: "/run/[id]", params: { id: run.id, branch: issue?.branch } });
  const forget = async () => {
    setRemoving(true);
    try {
      await prSource.forgetIssue(id);
      known.lose(id);
      router.back();
    } catch (e) {
      Alert.alert("Could not stop", messageOf(e));
      setRemoving(false);
    }
  };
  const openMine = async (number: number, url: string) => {
    if (!issue) return;
    setOpening(true);
    try {
      const pull = await prSource.openPull(issue, number);
      router.push({ pathname: "/pr/[id]", params: { id: pull.id } });
    } catch {
      // The project may have been removed from the list since.
      openLink(url);
    }
    setOpening(false);
  };
  const confirmForget = () =>
    Alert.alert("Stop working on this issue?", issue?.openUrl ? "It leaves your list. The branch with your work stays on GitHub." : "It leaves your list, and its empty branch in your fork is deleted.", [
      { text: "Keep", style: "cancel" },
      { text: "Stop", style: "destructive", onPress: () => void forget() },
    ]);

  if (!issue) {
    const retry = () => {
      setError(null);
      void load();
    };
    return <PagePreview kind="issue" glimpse={known.glimpses.get(id)?.value} problem={error} onRetry={retry} />;
  }

  const { home, setup, latestRun, latestQuestion } = issue;
  const active = latestRun && isActive(latestRun.state) ? latestRun : null;
  const taken = takenBy(issue, login);
  const mine = ownPull(issue, login);
  const ready = home !== undefined && setup.ready && !setup.outdated;
  const older = issue.totalComments - issue.comments.length;

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen
        options={{
          title: `Issue #${issue.number}`,
          headerRight: () => (
            <Pressable accessibilityRole="link" accessibilityLabel="Open on GitHub" hitSlop={12} onPress={() => openLink(issue.url)} style={styles.headerIcon}>
              <Icon name="mark-github" size={22} color={theme.accent} />
            </Pressable>
          ),
        }}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
            tintColor={theme.accent}
          />
        }
      >
        <LoadNote problem={error} loading={loading && !refreshing} at={at} now={now} onRetry={() => void load()} />
        <View style={styles.row}>
          <Avatar login={issue.owner} />
          <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.muted }]}>
            {issue.owner}/{issue.repo} · {timeAgo(issue.createdAt, now)}
          </Text>
        </View>
        <Text accessibilityRole="header" style={[text.title, { color: theme.text }]}>
          {issue.title}
        </Text>
        {issue.labels.length > 0 && <Text style={[text.small, { color: theme.muted }]}>{issue.labels.map((l) => l.name).join(" · ")}</Text>}
        <View style={styles.row}>
          <Button kind="quiet" fill icon="comment" label="Answer" onPress={() => setSheet("answer")} />
          {issue.canTriage && <Button kind="quiet" fill icon="tag" label="Labels" onPress={() => setSheet("labels")} />}
        </View>

        {taken && (
          <View style={[styles.notice, { backgroundColor: theme.notice }]}>
            <Icon name="alert" color={theme.onNotice} />
            <View style={styles.grow}>
              <Text style={[text.small, { color: theme.onNotice }]}>{taken}</Text>
              {issue.pulls.length > 0 && <TextButton link label="See the pull request" icon="git-pull-request" color={theme.onNotice} onPress={() => openLink(issue.pulls[0].url)} />}
            </View>
          </View>
        )}
        {mine && (
          <Card>
            <Text style={[text.strong, { color: theme.text }]}>Your pull request is open</Text>
            <Button icon="git-pull-request" label={`Go to #${mine.number}`} busy={opening} onPress={() => void openMine(mine.number, mine.url)} />
          </Card>
        )}
        {issue.openUrl && !mine && (
          <Card>
            <Text style={[text.strong, { color: theme.text }]}>Your change is pushed</Text>
            <Text style={[text.small, { color: theme.muted }]}>
              It is on {issue.branch} in your fork. Open the pull request on GitHub, fill in what the project asks for, and mention “Fixes #{issue.number}”. It then appears under My PRs.
            </Text>
            <Button icon="git-pull-request" label="Open the pull request" onPress={() => openLink(issue.openUrl!)} />
          </Card>
        )}
        {[latestRun, latestQuestion].map(
          (run) =>
            run &&
            run !== active && (
              <Pressable key={run.id} accessibilityRole="button" onPress={() => openRun(run)} style={[styles.run, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Icon name="sparkle-fill" size={18} color={theme.accent} />
                <View style={styles.grow}>
                  <Text style={[text.strong, { color: theme.text }]}>{run.state === "confirmed" ? "Pushed to your branch" : runLabel(run)}</Text>
                  <Text numberOfLines={2} style={[text.small, { color: theme.muted }]}>
                    {plainText(run.answer ?? run.report?.summary ?? run.reason ?? run.instruction)}
                  </Text>
                </View>
                <Icon name="chevron-right" color={theme.muted} />
              </Pressable>
            ),
        )}
        {!home && (
          <Card>
            <Text style={[text.small, { color: theme.text }]}>To solve this, you need your own copy of the project. Fork it, then pull down here to refresh.</Text>
            <TextButton link icon="repo-forked" label={`Fork ${issue.owner}/${issue.repo}`} onPress={() => openLink(`https://github.com/${issue.owner}/${issue.repo}/fork`)} />
          </Card>
        )}

        <Card>
          <View style={styles.row}>
            <Avatar login={issue.author} size={30} />
            <Text style={[text.strong, styles.grow, { color: theme.text }]}>{issue.author}</Text>
          </View>
          <LongText value={plainText(issue.body) || "No description."} />
        </Card>
        {issue.comments.length > 0 && <SectionTitle count={issue.totalComments}>Comments</SectionTitle>}
        {older > 0 && <TextButton link label={`See ${older} older on GitHub`} icon="link-external" onPress={() => openLink(issue.url)} />}
        {issue.comments.map((c) => (
          <Card key={c.url}>
            <View style={styles.row}>
              <Avatar login={c.author} size={30} />
              <Text numberOfLines={1} style={[text.strong, styles.grow, { color: theme.text }]}>
                {c.author}
                {c.isBot && <Text style={{ color: theme.muted, fontWeight: "400" }}> bot</Text>}
              </Text>
              <Text style={[text.small, { color: theme.muted }]}>{timeAgo(c.at, now)}</Text>
            </View>
            <LongText value={plainText(c.body) || "(no readable text)"} />
          </Card>
        ))}
        {issue.branch && !active && (
          <View style={styles.stop}>
            <TextButton icon="trash" color={theme.danger} label={removing ? "Stopping…" : "Stop working on this"} disabled={removing} onPress={confirmForget} />
          </View>
        )}
      </ScrollView>
      {active ? (
        <DockBar
          icon="check-circle-fill"
          solid={active.state === "staged"}
          working={active.state !== "staged"}
          label={runLabel(active)}
          hint={active.state === "staged" ? "Read it, then push it to your branch" : "You can leave this page"}
          onPress={() => openRun(active)}
        />
      ) : ready ? (
        <DockBar icon="sparkle-fill" label={issue.openUrl ? "Ask Claude for more" : "Solve with Claude"} hint="Or just ask about it" onPress={() => setSheet("claude")} />
      ) : home ? (
        <DockBar
          icon="tools"
          label={setup.ready ? "Update the Claude workflow" : "Set up Claude"}
          hint={`Once, in ${home.owner}/${home.repo}`}
          onPress={() => router.push({ pathname: "/setup/[id]", params: { id, issue: "1" } })}
        />
      ) : null}
      {sheet === "answer" && (
        <AnswerSheet
          issue={issue}
          body={draft}
          onBody={setDraft}
          onClose={() => setSheet(null)}
          onDone={() => {
            setSheet(null);
            void load();
          }}
        />
      )}
      {sheet === "labels" && (
        <LabelsSheet
          item={issue}
          onClose={() => setSheet(null)}
          onSaved={(labels) => {
            setSheet(null);
            setIssue({ ...issue, labels });
          }}
        />
      )}
      {sheet === "claude" && (
        <IssueSheet
          issue={issue}
          onClose={() => setSheet(null)}
          onStarted={(run) => {
            setSheet(null);
            openRun(run);
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 14, gap: 12, paddingBottom: 28 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
  headerIcon: { paddingHorizontal: 8 },
  notice: { flexDirection: "row", gap: 12, borderRadius: 14, padding: 14 },
  run: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 14 },
  stop: { alignItems: "center", paddingTop: 14 },
});
