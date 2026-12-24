import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Alert, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";

import { agentOf } from "../../agents";
import { useAgent, useSetup } from "../../agent";
import { go } from "../../go";
import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../Button";
import { AnswerSheet } from "../../inbox/AnswerSheet";
import { DockBar } from "../../inbox/DockBar";
import { ApiError } from "../../inbox/http";
import { ownPull, takenBy } from "../../inbox/issue";
import { IssueSheet } from "../../inbox/IssueSheet";
import { ItemFacts } from "../../inbox/ItemFacts";
import { isFresh, parsePending } from "../../inbox/known";
import { LoadNote } from "../../inbox/LoadNote";
import { isWorking } from "../../inbox/history";
import { isActive, plainText, runLabel, timeAgo } from "../../inbox/logic";
import { LongText } from "../../inbox/LongText";
import { ManageSheet } from "../../inbox/ManageSheet";
import { setGone, useGone } from "../../inbox/gone";
import { PagePreview } from "../../inbox/PagePreview";
import type { PullText } from "../../inbox/pull-text";
import { PullSheet } from "../../inbox/PullSheet";
import { knownNow } from "../../inbox/remember";
import { insertReply } from "../../inbox/replies";
import { SimilarCard } from "../../inbox/SimilarCard";
import { prSource } from "../../inbox/source";
import { TicketStatus } from "../../inbox/TicketsCard";
import { workName } from "../../inbox/tickets";
import type { IssueView, RunView, SetupReport } from "../../inbox/types";
import { useLogin } from "../../inbox/useLogin";
import { useManageAhead } from "../../inbox/useManageAhead";
import { useRun } from "../../inbox/useRun";
import { markOf } from "../../mark";
import { PageScroll, Screen } from "../../page";
import { atWork as teamAgent } from "../../team/team";
import { TeamBar } from "../../team/TeamBar";
import { useTeamOn } from "../../team/useTeam";
import { useTheme } from "../../theme";
import { PersonLink } from "../../profile/PersonLink";
import { Avatar, Card, Icon, openLink, SectionTitle, text, TextButton } from "../../ui";

/** Until it is read. */
const NOT_READY: SetupReport = { ready: false, checks: [] };

/** One issue: read it, let Claude solve it in the user's fork, then open the pull request. */
export default function IssueScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  // Starts over for another id: going back to an issue can land on a page that showed a different one.
  return <Issue key={id} opened={id} />;
}

function Issue({ opened }: { opened: string }) {
  const { name: ai } = useAgent();
  const [known] = useState(knownNow);
  // Opened from a project it has a stand-in, until the server answers with the real one.
  const [id, setId] = useState(() => known.ids.get(opened) ?? opened);
  const theme = useTheme();
  const { signOut } = useAuth();
  const login = useLogin();
  const gone = useGone();
  // A copy from an earlier visit shows until the new one is here.
  const [issue, setIssue] = useState<IssueView | null>(() => known.issues.get(id)?.value ?? null);
  /** When it was read. */
  const [at, setAt] = useState(() => known.issues.get(id)?.at);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const [sheet, setSheet] = useState<"claude" | "answer" | "manage" | "pull" | null>(null);
  const [draft, setDraft] = useState("");
  const [pullText, setPullText] = useState<PullText | null>(null);
  const [removing, setRemoving] = useState(false);
  const [opening, setOpening] = useState(false);

  const messageOf = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      return e instanceof Error ? e.message : "Something went wrong.";
    },
    [signOut],
  );
  // Only the newest load may change the page, so an answer from before a write never hides what it did.
  const turn = useRef(0);
  const load = useCallback(async () => {
    const mine = ++turn.current;
    setLoading(true);
    const asked = Date.now();
    try {
      const pending = parsePending(id);
      if (pending) {
        const real = await prSource.openIssue(pending, pending.number);
        known.found(id, real.id);
        // Loads again, by that id.
        return setId(real.id);
      }
      const next = await prSource.getIssue(id);
      if (mine !== turn.current) return;
      known.issues.set(id, next, asked);
      setIssue(next);
      setAt(asked);
      setError(null);
    } catch (e) {
      if (mine !== turn.current) return;
      if (e instanceof ApiError && e.code === "not_found") known.lose(id);
      setError(messageOf(e));
    } finally {
      if (mine === turn.current) {
        setNow(Date.now());
        setLoading(false);
      }
    }
  }, [known, id, messageOf]);
  // Shows what Claude is doing. Once it is done, the page has more to say, such as where the change went.
  const follow = useCallback(
    (run: RunView) => {
      setIssue((now) => now && { ...now, ...(run.id === now.latestRun?.id ? { latestRun: run } : run.id === now.latestQuestion?.id ? { latestQuestion: run } : {}) });
      if (!isActive(run.state)) void load();
    },
    [load],
  );
  useRun(issue?.latestRun ?? null, follow);
  useRun(issue?.latestQuestion ?? null, follow);
  const team = useTeamOn(id, issue?.latestRun, load);
  const canManage = issue !== null && (issue.canTriage || (issue.canClose && !issue.open));
  useManageAhead(canManage && !loading ? issue : undefined);
  // Also on the way back from Claude's run or from the setup.
  useFocusEffect(
    useCallback(() => {
      const seen = known.issues.get(id);
      // The page of a run says at once what became of it, before this one is read again.
      if (seen) setIssue((now) => now && { ...now, latestRun: seen.value.latestRun, latestQuestion: seen.value.latestQuestion });
      const working = [seen?.value.latestRun, seen?.value.latestQuestion].some((run) => run && isActive(run.state));
      if (working || !isFresh(seen?.at, known.wroteAt, Date.now())) void load();
    }, [known, id, load]),
  );

  const openRun = (run: RunView) => go({ pathname: "/run/[id]", params: { id: run.id, branch: issue?.branch } });
  const forget = async () => {
    setRemoving(true);
    try {
      await prSource.forgetIssue(id);
      known.lose(id);
      setGone(id, true);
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
      go({ pathname: "/pr/[id]", params: { id: pull.id } });
    } catch {
      // The project may have been removed from the list since.
      openLink(url);
    }
    setOpening(false);
  };
  const confirmForget = () =>
    Alert.alert(`Stop working on this ${issue?.ticket ? "ticket" : "issue"}?`, issue?.openUrl ? "It leaves your list. The branch with your work stays on GitHub." : "It leaves your list, and its empty branch in your fork is deleted.", [
      { text: "Keep", style: "cancel" },
      { text: "Stop", style: "destructive", onPress: () => void forget() },
    ]);

  const setup = useSetup(issue?.setup) ?? NOT_READY;
  if (!issue) {
    const retry = () => {
      setError(null);
      void load();
    };
    return <PagePreview kind="issue" glimpse={known.glimpses.get(id)?.value} problem={error} onRetry={retry} />;
  }

  const { home, ticket } = issue;
  const latestRun = issue.latestRun && !gone.has(issue.latestRun.id) ? issue.latestRun : undefined;
  // What a team asked is on its own page.
  const latestQuestion = issue.latestQuestion && !issue.latestQuestion.team && !gone.has(issue.latestQuestion.id) ? issue.latestQuestion : undefined;
  const active = latestRun && isActive(latestRun.state) ? latestRun : null;
  const taken = takenBy(issue, login);
  const mine = ownPull(issue, login);
  const ready = home !== undefined && setup.ready && !setup.outdated;
  const older = issue.totalComments - issue.comments.length;

  const atWork = [latestRun, latestQuestion].find((run) => run && isWorking(run.state));
  return (
    <Screen working={atWork !== undefined || team?.state === "working"} agent={team?.state === "working" ? teamAgent(team) : agentOf(atWork ?? latestRun ?? latestQuestion).id}>
      <Stack.Screen
        options={{
          title: workName(issue),
          headerRight: () => (
            <Pressable accessibilityRole="link" accessibilityLabel={ticket ? "Open in Jira" : "Open on GitHub"} hitSlop={12} onPress={() => openLink(issue.url)} style={styles.headerIcon}>
              <Icon name={ticket ? "link-external" : "mark-github"} size={22} color={theme.accent} />
            </Pressable>
          ),
        }}
      />
      <PageScroll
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
            {issue.owner}/{issue.repo}{issue.createdAt ? ` · ${timeAgo(issue.createdAt, now)}` : ""}
          </Text>
        </View>
        <Text accessibilityRole="header" style={[text.title, { color: theme.text }]}>
          {issue.title}
        </Text>
        <ItemFacts labels={issue.labels} assignees={ticket ? [] : issue.assignees} />
        {ticket && <TicketStatus ticket={ticket} url={issue.url} />}
        {!ticket && (
          <View style={styles.row}>
            <Button kind="quiet" fill icon="comment" label="Answer" onPress={() => setSheet("answer")} />
            {canManage && <Button kind="quiet" fill icon="tools" label="Manage" onPress={() => setSheet("manage")} />}
          </View>
        )}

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
              It is on {issue.branch} in your fork. Write what the pull request says, then open it on GitHub. It then appears under My PRs.
            </Text>
            <Button icon="git-pull-request" label="Write the pull request" onPress={() => setSheet("pull")} />
          </Card>
        )}
        {[latestRun, latestQuestion].map(
          (run) =>
            run &&
            run !== active &&
            // The bar below says it for the whole team.
            !(team && run.team === team.id) && (
              <Pressable key={run.id} accessibilityRole="button" onPress={() => openRun(run)} style={[styles.run, { backgroundColor: theme.card, borderColor: theme.border }]}>
                <Icon name="sparkle-fill" size={18} color={theme.agentMark} />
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
          <PersonLink login={issue.author} off={ticket !== undefined || issue.authorIsBot !== false} style={styles.row}>
            <Avatar login={issue.author} size={30} letter={ticket !== undefined} />
            <Text style={[text.strong, styles.grow, { color: theme.text }]}>{issue.author}</Text>
          </PersonLink>
          <LongText value={plainText(issue.body) || "No description."} />
        </Card>
        {!ticket && (
          <SimilarCard
            issue={issue}
            now={now}
            onDuplicate={(number) => {
              const words = `Duplicate of #${number}`;
              if (!draft.includes(words)) setDraft(insertReply(draft, words));
              setSheet("answer");
            }}
          />
        )}
        {issue.comments.length > 0 && <SectionTitle count={issue.totalComments}>Comments</SectionTitle>}
        {older > 0 && <TextButton link label={`See ${older} older ${ticket ? "in Jira" : "on GitHub"}`} icon="link-external" onPress={() => openLink(issue.url)} />}
        {issue.comments.map((c) => (
          <Card key={c.url}>
            <View style={styles.row}>
              <PersonLink login={c.author} off={ticket !== undefined || c.isBot} style={[styles.row, styles.grow]}>
                <Avatar login={c.author} size={30} letter={ticket !== undefined} />
                <Text numberOfLines={1} style={[text.strong, styles.grow, { color: theme.text }]}>
                  {c.author}
                  {c.isBot && <Text style={{ color: theme.muted, fontWeight: "400" }}> bot</Text>}
                </Text>
              </PersonLink>
              <Text style={[text.small, { color: theme.muted }]}>{timeAgo(c.at, now)}</Text>
            </View>
            <LongText value={plainText(c.body) || "(no readable text)"} />
          </Card>
        ))}
        {issue.branch && !active && !team && (
          <View style={styles.stop}>
            <TextButton icon="trash" color={theme.danger} label={removing ? "Stopping…" : "Stop working on this"} disabled={removing} onPress={confirmForget} />
          </View>
        )}
      </PageScroll>
      {team ? (
        <TeamBar team={team} />
      ) : active ? (
        <DockBar
          agent
          icon="check-circle-fill"
          solid={active.state === "staged"}
          mark={active.state === "staged" ? undefined : markOf(active.state)}
          label={runLabel(active)}
          hint={active.state === "staged" ? "Read it, then push it to your branch" : "You can leave this page"}
          onPress={() => openRun(active)}
        />
      ) : ticket?.problem ? null : ready ? (
        <DockBar icon="sparkle-fill" label={issue.openUrl ? `Ask ${ai} for more` : `Solve with ${ai}`} hint="Or just ask about it" onPress={() => setSheet("claude")} />
      ) : home ? (
        <DockBar
          agent
          icon="tools"
          label={setup.ready ? "Update the workflow" : `Set up ${ai}`}
          hint={`Once, in ${home.owner}/${home.repo}`}
          onPress={() => go({ pathname: "/setup/[id]", params: { id, issue: "1" } })}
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
      {sheet === "manage" && (
        <ManageSheet
          item={issue}
          onClose={({ changed, shown, saved }) => {
            setSheet(null);
            if (!changed) return;
            const { labels, assignees } = issue;
            // An answer that is on its way may be from before this.
            turn.current++;
            setIssue((now) => now && { ...now, ...shown });
            void saved.then((all) => {
              if (!all) setIssue((now) => now && { ...now, labels, assignees });
              return load();
            });
          }}
        />
      )}
      {sheet === "pull" && (
        <PullSheet
          issue={issue}
          words={pullText}
          onWords={setPullText}
          onClose={() => setSheet(null)}
          onStarted={(run) => {
            setSheet(null);
            openRun(run);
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
          onTeam={({ id: started }) => {
            setSheet(null);
            go({ pathname: "/team/[id]", params: { id: started } });
          }}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, gap: 12, paddingBottom: 28 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
  headerIcon: { paddingHorizontal: 8 },
  notice: { flexDirection: "row", gap: 12, borderRadius: 22, padding: 14 },
  run: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 14 },
  stop: { alignItems: "center", paddingTop: 14 },
});
