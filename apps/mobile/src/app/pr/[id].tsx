import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { Alert, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";

import { agentOf } from "../../agents";
import { useAgent, useSetup } from "../../agent";
import { go } from "../../go";
import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../Button";
import { AskSheet } from "../../inbox/AskSheet";
import { Badges } from "../../inbox/Badges";
import { CommentSheet } from "../../inbox/CommentSheet";
import { quote } from "../../inbox/edit";
import { useInstalled } from "../../inbox/useInstalled";
import { useManageAhead } from "../../inbox/useManageAhead";
import { useTalk } from "../../inbox/useTalk";
import { CheckupCard } from "../../inbox/CheckupCard";
import { AgentBar } from "../../inbox/AgentBar";
import { atWork as teamAgent } from "../../team/team";
import { TeamBar } from "../../team/TeamBar";
import { useTeamOn } from "../../team/useTeam";
import type { Talk } from "../../inbox/ConversationActions";
import { ConversationCard } from "../../inbox/ConversationCard";
import { Dock, DockBar } from "../../inbox/DockBar";
import { ApiError } from "../../inbox/http";
import { isFresh, itemKey, parsePending } from "../../inbox/known";
import { LoadNote } from "../../inbox/LoadNote";
import { isWorking } from "../../inbox/history";
import { type Attachment, canRerun, canUpdateBranch, CHECK_LABEL, isActive, onlyAnswered, plainText, readable, rerunning, REVIEW_LABEL, runLabel, sortChecks, timeAgo } from "../../inbox/logic";
import { ItemFacts } from "../../inbox/ItemFacts";
import { ManageSheet } from "../../inbox/ManageSheet";
import { ExplainCard } from "../../inbox/ExplainCard";
import { LongText } from "../../inbox/LongText";
import { isOver, type NextAction, nextStep } from "../../inbox/next";
import { NextStep } from "../../inbox/NextStep";
import { PagePreview } from "../../inbox/PagePreview";
import { knownNow } from "../../inbox/remember";
import { attachConversation, type Conversation, groupComments, openConversations, overLimit } from "../../inbox/review";
import { prSource } from "../../inbox/source";
import type { PrCheck, PrDetail, Reviewer, RunView } from "../../inbox/types";
import { TicketsCard } from "../../inbox/TicketsCard";
import { SquashBranch } from "../../inbox/SquashBranch";
import { UpdateBranch } from "../../inbox/UpdateBranch";
import { type Checkup, useCheckup } from "../../inbox/useCheckup";
import { useLogin } from "../../inbox/useLogin";
import { useSeenNews } from "../../inbox/useNews";
import { settled } from "../../inbox/soon";
import { useSoon } from "../../inbox/useSoon";
import { setGone, useGone } from "../../inbox/gone";
import { useRerun } from "../../inbox/useRerun";
import { useRun } from "../../inbox/useRun";
import { PageScroll, Screen } from "../../page";
import { Chip, Segmented } from "../../Segmented";
import { WaitingSheet } from "../../inbox/WaitingSheet";
import { MuteRow } from "../../push/MuteRow";
import { MONO, type Theme, useTheme } from "../../theme";
import { PersonLink } from "../../profile/PersonLink";
import { Avatar, Card, Icon, type IconName, openLink, SectionTitle, text, TextButton } from "../../ui";

type Tab = "Overview" | "Comments" | "Checks";
const NONE: PrDetail["threads"] = [];
/** How long GitHub can take to show that checks run again. */
const SHOWN_BY_MS = 6_000;

/** Starts over for another id: going back to a pull request can land on a page that showed a different one. */
export default function PrScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PullRequest key={id} opened={id} />;
}

function PullRequest({ opened }: { opened: string }) {
  const agent = useAgent();
  const { name: ai } = agent;
  const [known] = useState(knownNow);
  // Opened from a project it has a stand-in, until the server answers with the real one.
  const [id, setId] = useState(() => known.ids.get(opened) ?? opened);
  const theme = useTheme();
  const { signOut } = useAuth();
  /** `at`: when it was read. A copy from an earlier visit shows until the new one is here. */
  const [pr, setPr] = useState<{ detail: PrDetail; now: number; at: number } | null>(() => {
    const seen = known.prs.get(id);
    return seen ? { detail: seen.value, now: Date.now(), at: seen.at } : null;
  });
  const gone = useGone();
  const [lastRun, setRun] = useState<RunView | null>(pr?.detail.latestRun ?? null);
  const [lastQuestion, setQuestion] = useState<RunView | null>(pr?.detail.latestQuestion ?? null);
  const run = lastRun && !gone.has(lastRun.id) ? lastRun : null;
  // What a team asked is on its own page.
  const question = lastQuestion && !lastQuestion.team && !gone.has(lastQuestion.id) ? lastQuestion : null;
  const [error, setError] = useState<string | null>(null);
  /** Why it could not be loaded. */
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>("Overview");
  const [asking, setAsking] = useState(false);
  const [managing, setManaging] = useState(false);
  const [goodbye, setGoodbye] = useState("");
  /** The user closed it here. It can't be read again until it is reopened. */
  const [closed, setClosed] = useState(false);
  const [starting, setStarting] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [words, setWords] = useState("");
  const [attached, setAttached] = useState<Attachment[]>([]);
  const [showAll, setShowAll] = useState(false);
  const [replies, setReplies] = useState<Record<string, string>>({});
  /** Ids of the ticked conversations, or null when the user isn't picking. */
  const [picked, setPicked] = useState<string[] | null>(null);
  const login = useLogin();
  const outside = useInstalled(pr?.detail.owner ?? "") === false;
  /** The comment being written, with the id of the one it rewrites. */
  const [commenting, setCommenting] = useState<{ id?: string; body: string } | null>(null);
  const [comment, setComment] = useState("");
  const checkup = useCheckup(parsePending(id) ? null : id, pr?.detail);
  useRun(run, setRun);
  useRun(question, setQuestion);
  useSeenNews("prId", pr?.detail.id, pr?.at);

  // Only the newest load may change the page, so an answer from before a write never hides what it did.
  const turn = useRef(0);
  const inFlight = useRef(false);

  const load = useCallback(async () => {
    const mine = ++turn.current;
    inFlight.current = true;
    setLoading(true);
    try {
      const pending = parsePending(id);
      if (pending) {
        const real = await prSource.openPull(pending, pending.number);
        known.found(id, real.id);
        // Loads again, by that id.
        return setId(real.id);
      }
      // The list may be reading it at this moment. Any later load is there to find what is new.
      const { value: detail, at } = await known.pulls.ask(id, mine === 1 ? known.wroteAt : Infinity, () => prSource.get(id));
      if (mine !== turn.current) return;
      known.sawPull(detail, at);
      setPr({ detail, now: Date.now(), at });
      setRun(detail.latestRun ?? null);
      setQuestion(detail.latestQuestion ?? null);
      setError(null);
      setProblem(null);
    } catch (e) {
      if (mine !== turn.current) return;
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      const gone = e instanceof ApiError && e.code === "not_found";
      if (gone) {
        known.lose(id);
        setGone(id, true);
        const at = known.glimpses.get(id)?.value;
        if (at) setGone(itemKey(at, at.number), true);
      }
      setProblem(gone ? "This pull request is no longer open." : e instanceof Error ? e.message : "Something went wrong.");
      setPr((shown) => shown && { ...shown, now: Date.now() });
    } finally {
      if (mine === turn.current) {
        inFlight.current = false;
        setRefreshing(false);
        setLoading(false);
      }
    }
  }, [known, id, signOut]);

  /** Changes what the page shows without asking the server. */
  const patch = (to: (detail: PrDetail) => PrDetail) => {
    setPr((shown) => shown && { ...shown, detail: to(shown.detail) });
    const seen = known.prs.get(id);
    if (seen) known.prs.set(id, to(seen.value), seen.at);
    // What is being read now may be from before this.
    if (inFlight.current) void load();
  };
  const again = useRerun({
    onStarted: (headSha) => {
      patch((all) => rerunning(all, headSha));
      // GitHub needs a moment to show them as running.
      setTimeout(() => void load(), SHOWN_BY_MS);
    },
    onMoved: () => void load(),
    onProblem: setError,
  });
  const { threads: said, pending, resolve, reply, comment: post } = useSoon({
    id: pr?.detail.id ?? id,
    threads: pr?.detail.threads ?? NONE,
    login,
    onDone: (one) => patch((all) => ({ ...all, threads: settled(all.threads, one) })),
    reload: load,
    // Words written since are newer.
    onUnsent: (conversation, body) => conversation === null ? setComment((now) => now || body) : setReplies((all) => ({ ...all, [conversation]: all[conversation] || body })),
  });
  const { threads, ...talking } = useTalk(pr?.detail, said, (to) => patch((all) => ({ ...all, threads: to(all.threads) })), load);
  const team = useTeamOn(id, run, load);
  // An older backend doesn't say, and the sheet does.
  const canManage = pr !== null && (pr.detail.role !== "reviewer" || (pr.detail.canTriage ?? true));
  useManageAhead(canManage && !loading ? pr.detail : undefined);
  const conversations = useMemo(() => groupComments(threads), [threads]);
  const open = useMemo(() => openConversations(conversations, login), [conversations, login]);

  // Also on the way back from the changes or setup page, where things may have moved.
  useFocusEffect(
    useCallback(() => {
      const seen = known.prs.get(id);
      // The page of a run says at once what became of it, before this one is read again.
      const newer = (last?: RunView) => (shown: RunView | null) => (last && (!shown || shown.id === last.id || Date.parse(last.createdAt) > Date.parse(shown.createdAt)) ? last : shown);
      setRun(newer(seen?.value.latestRun));
      setQuestion(newer(seen?.value.latestQuestion));
      const working = seen?.value.latestRun && isActive(seen.value.latestRun.state);
      if (working || !isFresh(seen?.at, known.wroteAt, Date.now())) void load();
    }, [known, id, load]),
  );

  const setup = useSetup(pr?.detail.setup);
  if (!pr) {
    const retry = () => {
      setProblem(null);
      void load();
    };
    return <PagePreview kind="pull request" glimpse={known.glimpses.get(id)?.value} problem={problem} onRetry={retry} />;
  }

  const { now } = pr;
  const detail = { ...pr.detail, threads, setup: setup ?? pr.detail.setup };
  const failed = detail.checks.filter((c) => c.state === "failed").length;
  const mine = detail.role !== "reviewer";
  const waiting = detail.checks.some((c) => c.state === "waiting_approval");
  // One run at a time, so there is nothing to offer while one is going.
  const canAsk = mine && !closed && detail.setup.ready && !(run && isActive(run.state)) && !team;
  const ask = (a: Attachment) => {
    setAttached((list) => (list.some((x) => x.id === a.id) ? list : [...list, a]));
    setAsking(true);
  };
  // Closed, it asks nothing of anyone.
  const step = closed ? null : nextStep(detail, run, checkup.items, now, agent);
  const update = async () => {
    setUpdating(true);
    let failure: string | null = null;
    try {
      await prSource.updateBranch(detail.id);
    } catch (e) {
      failure = e instanceof Error ? e.message : "Something went wrong.";
    }
    await load();
    if (failure) setError(failure);
    setUpdating(false);
  };
  const follow = (action: NextAction) => {
    if (action.kind === "ask") {
      setWords(action.words);
      setAttached(action.attachments);
      setAsking(true);
    } else if (action.kind === "run") openRun(action.runId, detail);
    else if (action.kind === "tab") setTab(action.tab);
    else if (action.kind === "url") openLink(action.url);
    else if (action.kind === "setup") go({ pathname: "/setup/[id]", params: { id: detail.id } });
    else if (action.kind === "review") openFiles(detail.id);
    else if (action.kind === "manage") setManaging(true);
    else if (action.kind === "rerun") void again.rerun(detail);
    else if (action.kind === "update") {
      Alert.alert("Update this branch?", `This merges the latest ${detail.baseBranch} into ${detail.head.branch} as you. Maintainers will see the new commit.`, [
        { text: "Cancel", style: "cancel" },
        { text: "Update", onPress: () => void update() },
      ]);
    }
  };
  const askPicked = (list: Attachment[]) => {
    setAttached(list);
    setPicked(null);
    setAsking(true);
  };

  const atWork = [run, question].find((r) => r !== null && isWorking(r.state));
  return (
    <Screen working={atWork !== undefined || team?.state === "working"} agent={team?.state === "working" ? teamAgent(team) : agentOf(atWork ?? run ?? question).id}>
      <Stack.Screen
        options={{
          title: `#${detail.number}`,
          headerRight: () => (
            <Pressable accessibilityRole="link" accessibilityLabel="Open on GitHub" hitSlop={12} onPress={() => openLink(detail.url)} style={styles.headerIcon}>
              <Icon name="mark-github" size={22} color={theme.accent} />
            </Pressable>
          ),
        }}
      />
      <PageScroll
        contentContainerStyle={styles.content}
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
        <LoadNote problem={closed ? null : problem} loading={loading && !refreshing} at={pr.at} now={now} onRetry={() => void load()} />
        {error && !closed && (
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error}
          </Text>
        )}
        {closed && (
          <Card>
            <Text style={[text.strong, { color: theme.text }]}>You closed this pull request</Text>
            <Text style={[text.small, { color: theme.muted }]}>It was not merged. To undo this, tap Manage before you leave this page. Later you can reopen it on GitHub.</Text>
          </Card>
        )}
        <View style={styles.row}>
          <Avatar login={detail.owner} size={22} />
          <Text style={[text.small, styles.grow, { color: theme.muted }]}>
            {detail.owner}/{detail.repo} · {timeAgo(detail.updatedAt, now)}
          </Text>
        </View>
        <Text accessibilityRole="header" style={[text.title, { color: theme.text }]}>
          {detail.title}
        </Text>
        {!mine && detail.author && (
          <PersonLink login={detail.author} style={styles.row}>
            <Avatar login={detail.author} size={30} />
            <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.muted }]}>
              Opened by <Text style={{ color: theme.text, fontWeight: "600" }}>{detail.author}</Text>
            </Text>
          </PersonLink>
        )}
        <Badges badges={detail.badges} />
        <ItemFacts labels={detail.labels} assignees={detail.assignees} />
        {!closed && (
          <MuteRow
            key={detail.id}
            pr={detail}
            onChanged={(muted) => {
              const seen = known.prs.get(detail.id);
              if (seen) known.prs.set(detail.id, { ...seen.value, muted }, seen.at);
            }}
          />
        )}
        {detail.draft && (
          <View style={styles.row}>
            <Icon name="git-pull-request-draft" color={theme.muted} />
            <Text style={[text.small, styles.grow, { color: theme.muted }]}>Draft: not ready for review yet</Text>
          </View>
        )}
        <View style={styles.row}>
          {!closed && <Button kind="quiet" fill icon="comment" label="Comment" onPress={() => setCommenting({ body: comment })} />}
          {canManage && <Button kind="quiet" fill icon="tools" label="Manage" onPress={() => setManaging(true)} />}
        </View>

        <Segmented
          options={(["Overview", "Comments", "Checks"] as const).map((key) => {
            const count = key === "Comments" ? open.length : key === "Checks" ? detail.checks.length : 0;
            return { key, label: count > 0 ? `${key} ${count}` : key, alert: key === "Checks" && failed > 0 };
          })}
          value={tab}
          onChange={(next) => {
            setTab(next);
            setPicked(null);
          }}
        />

        {tab === "Overview" && step && (
          // Combining commits has its own card just below, with the message and the warning.
          <NextStep step={step.action?.kind === "squash" ? { ...step, action: undefined } : step} busy={updating || again.busy} onAction={follow} />
        )}
        {mine && !closed && tab !== "Comments" && !(tab === "Overview" && step?.action?.kind === "update") && canUpdateBranch(detail, run) && <UpdateBranch pr={detail} onUpdated={load} />}
        {mine && !closed && tab !== "Comments" && !(run && isActive(run.state)) && <SquashBranch pr={detail} onDone={load} />}
        {mine && !closed && detail.setup.ready && detail.setup.outdated && (
          <TextButton
            label={"A better workflow is available. Update"}
            icon="zap"
            onPress={() => go({ pathname: "/setup/[id]", params: { id: detail.id } })}
          />
        )}
        {tab === "Overview" && !mine && !closed && (
          <ExplainCard
            pr={detail}
            question={question}
            onStarted={(started) => {
              setQuestion(started);
              openRun(started.id, detail);
            }}
            onAsk={() => setAsking(true)}
          />
        )}
        {tab === "Overview" && <Overview pr={detail} run={mine ? run : null} question={question} checkup={checkup} onAsk={canAsk ? ask : undefined} />}
        {tab === "Comments" && (
          <Comments
            all={conversations}
            open={open}
            now={now}
            talk={{ pr: detail, replies, onReply: (conversation, body) => setReplies((all) => ({ ...all, [conversation]: body })), pending, onResolve: resolve, onSend: reply, login, outside, ...talking,
              onQuote: (one) => setCommenting({ body: quote({ author: one.author, body: readable(one.body) }, comment) }),
              onEdit: (one) => setCommenting({ id: one.id, body: one.body }) }}
            showAll={showAll}
            onShowAll={setShowAll}
            picked={canAsk ? picked : null}
            onPicked={setPicked}
            onAsk={canAsk ? ask : undefined}
          />
        )}
        {tab === "Checks" && waiting && detail.canTriage && !mine && !closed && <Button icon="hourglass" label="See what would run" onPress={() => setStarting(true)} />}
        {tab === "Checks" && !closed && canRerun(detail, run) && <Button kind="quiet" icon="sync" label="Run the failed checks again" busy={again.busy} onPress={() => void again.rerun(detail)} />}
        {tab === "Checks" &&
          (detail.checks.length === 0 ? <Empty icon="checklist" label="No checks reported" /> : <Checks checks={detail.checks} />)}
      </PageScroll>

      {closed ? null : !mine ? (
        <DockBar
          icon="code-review"
          label="Review"
          hint={detail.badges.includes("new_commits") ? "There are new commits since your last one" : "Read the changes, then approve or comment"}
          onPress={() => openFiles(detail.id)}
        />
      ) : picked && canAsk ? (
        <PickBar conversations={conversations} open={open} picked={picked} words={words} onPicked={setPicked} onAsk={askPicked} />
      ) : team ? (
        <TeamBar team={team} />
      ) : (
        <AgentBar pr={detail} run={run} onAsk={() => setAsking(true)} />
      )}
      {managing && (
        <ManageSheet
          item={detail}
          goodbye={{ words: goodbye, onWords: setGoodbye }}
          onClose={({ changed, change, shown, saved }) => {
            setManaging(false);
            const isClosed = change ? change.state === "closed" : closed;
            setClosed(isClosed);
            if (change) setGone(detail.id, isClosed);
            if (change?.id && change.id !== detail.id) router.replace({ pathname: "/pr/[id]", params: { id: change.id } });
            else if (changed && !isClosed) {
              const { labels, assignees, draft } = pr.detail;
              patch((all) => ({ ...all, ...shown }));
              void saved.then((all) => {
                if (!all) patch((now) => ({ ...now, labels, assignees, draft }));
                return load();
              });
            }
          }}
        />
      )}
      {commenting && (
        <CommentSheet
          item={detail}
          comment={commenting.id}
          body={commenting.body}
          onBody={(body) => {
            setCommenting({ ...commenting, body });
            if (!commenting.id) setComment(body);
          }}
          onClose={() => setCommenting(null)}
          onSend={(body) => {
            setComment("");
            // The open ones leave out the user's own, which would look as if it was lost.
            setShowAll(true);
            setCommenting(null);
            setTab("Comments");
            void post(detail, body);
          }}
          onDone={() => {
            setCommenting(null);
            setTab("Comments");
            void load();
          }}
        />
      )}
      {starting && (
        <WaitingSheet
          item={detail}
          onClose={() => setStarting(false)}
          onStarted={() => {
            setStarting(false);
            void load();
          }}
        />
      )}
      {asking && (
        <AskSheet
          pr={detail}
          conversations={conversations}
          now={now}
          words={words}
          attached={attached}
          onWords={setWords}
          onAttached={setAttached}
          onClose={() => setAsking(false)}
          onStarted={(started) => {
            if (started.mode === "ask") {
              setQuestion(started);
              openRun(started.id, detail);
            } else setRun(started);
            setAsking(false);
            setWords("");
            setAttached([]);
          }}
          onTeam={({ id: started }) => {
            setAsking(false);
            setWords("");
            setAttached([]);
            go({ pathname: "/team/[id]", params: { id: started } });
          }}
        />
      )}
    </Screen>
  );
}

const openFiles = (id: string) => go({ pathname: "/pr/[id]/files", params: { id } });

const reviewLook = (state: Reviewer["state"], theme: Theme): [IconName, string] =>
  state === "approved" ? ["check-circle-fill", theme.success]
  : state === "changes_requested" ? ["file-diff", theme.danger]
  : state === "requested" ? ["hourglass", theme.warning]
  : ["comment", theme.muted];

const openRun = (id: string, pr: PrDetail) => go({ pathname: "/run/[id]", params: { id, branch: pr.head.branch } });

function Overview({ pr, run, question, checkup, onAsk }: { pr: PrDetail; run: RunView | null; question: RunView | null; checkup: Checkup; onAsk?: (a: Attachment) => void }) {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const description = plainText(pr.body);
  // Once the checks it was about pass, why it changed nothing is history. The Claude tab still has it.
  const finished = run && (run.state === "failed" || run.state === "confirmed") && !isOver(pr, run) ? run : null;
  const answered = finished !== null && onlyAnswered(finished);
  return (
    <>
      {finished && (
        <Pressable accessibilityRole="button" onPress={() => openRun(finished.id, pr)}>
          <Card>
            <View style={styles.row}>
              <Icon name={finished.state === "confirmed" ? "check-circle-fill" : answered ? "comment-discussion" : "alert"} color={finished.state === "confirmed" || answered ? theme.success : theme.warning} />
              <Text style={[text.strong, styles.grow, { color: theme.text }]}>{answered ? runLabel(finished) : `The last run: ${runLabel(finished).replace(/^[A-Z]/, (c) => c.toLowerCase())}`}</Text>
              <Icon name="chevron-right" color={theme.muted} />
            </View>
            <Text numberOfLines={3} style={[text.small, { color: theme.muted }]}>
              {plainText(finished.reason ?? (finished.report?.summary || finished.instruction))}
            </Text>
          </Card>
        </Pressable>
      )}

      {question && question.state !== "discarded" && pr.role !== "reviewer" && (
        <Pressable accessibilityRole="button" onPress={() => openRun(question.id, pr)}>
          <Card>
            <View style={styles.row}>
              <Icon name="comment-discussion" color={theme.accent} />
              <Text numberOfLines={1} style={[text.strong, styles.grow, { color: theme.text }]}>
                {plainText(question.instruction)}
              </Text>
              <Icon name="chevron-right" color={theme.muted} />
            </View>
            <Text numberOfLines={3} style={[text.small, { color: theme.muted }]}>
              {question.answer ? plainText(question.answer) : runLabel(question)}
            </Text>
          </Card>
        </Pressable>
      )}

      <TicketsCard pr={pr} />
      <CheckupCard checkup={checkup} onAsk={onAsk} />
      <Pressable accessibilityRole="button" onPress={() => openFiles(pr.id)}>
        <Card>
          <View style={styles.row}>
            <Icon name="file-diff" size={18} color={theme.accent} />
            <Text style={[text.strong, styles.grow, { color: theme.text }]}>Read the changes</Text>
            <Icon name="chevron-right" color={theme.muted} />
          </View>
        </Card>
      </Pressable>

      <SectionTitle count={pr.reviewers.length}>Reviewers</SectionTitle>
      <Card>
        {pr.reviewers.length === 0 && <Text style={[text.small, { color: theme.muted }]}>Nobody has reviewed this yet.</Text>}
        {pr.reviewers.map((r) => {
          const [icon, color] = reviewLook(r.state, theme);
          return (
            <View key={r.login} style={styles.row}>
              {/* One that is only asked can be a team. */}
              <PersonLink login={r.login} off={r.isBot || r.state === "requested"} style={[styles.row, styles.grow]}>
                <Avatar login={r.login} size={30} />
                <Text numberOfLines={1} style={[text.body, styles.grow, { color: theme.text }]}>
                  {r.login.replace(/\[bot\]$/, "")}
                  {r.isBot && <Text style={{ color: theme.muted }}> bot</Text>}
                </Text>
              </PersonLink>
              <Icon name={icon} color={color} />
              <Text style={[text.small, { color, fontWeight: "600" }]}>{REVIEW_LABEL[r.state] ?? r.state}</Text>
            </View>
          );
        })}
      </Card>

      <SectionTitle>Description</SectionTitle>
      <Card>
        {description ? <LongText value={description} /> : <Text style={[text.small, { color: theme.muted }]}>No description.</Text>}
        <View style={[styles.branches, { borderColor: theme.border }]}>
          <Icon name="git-branch" color={theme.muted} />
          <Text style={[styles.mono, styles.grow, { color: theme.muted }]}>
            {pr.head.branch} → {pr.baseBranch}
          </Text>
        </View>
      </Card>
    </>
  );
}

function Checks({ checks }: { checks: PrCheck[] }) {
  const theme = useTheme();
  const look: Record<PrCheck["state"], [IconName, string]> = {
    failed: ["x-circle-fill", theme.danger],
    waiting_approval: ["hourglass", theme.warning],
    running: ["sync", theme.accent],
    passed: ["check-circle-fill", theme.success],
  };
  return (
    <Card>
      {sortChecks(checks).map((check, i) => {
        const [icon, color] = look[check.state] ?? ["question", theme.muted];
        return (
          <Pressable
            key={`${check.name}-${i}`}
            accessibilityRole="link"
            accessibilityLabel={`${check.name}, ${CHECK_LABEL[check.state] ?? check.state}`}
            onPress={() => openLink(check.url)}
            style={[styles.row, styles.tall]}
          >
            <Icon name={icon} size={18} color={color} />
            <Text style={[text.body, styles.grow, { color: theme.text }]}>{check.name}</Text>
            {check.state !== "passed" && <Text style={[text.small, { color, fontWeight: "600" }]}>{CHECK_LABEL[check.state] ?? check.state}</Text>}
          </Pressable>
        );
      })}
    </Card>
  );
}

function Empty({ icon, label }: { icon: IconName; label: string }) {
  const theme = useTheme();
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={28} color={theme.muted} />
      <Text style={[text.body, { color: theme.muted }]}>{label}</Text>
    </View>
  );
}

interface CommentsProps {
  all: Conversation[];
  open: Conversation[];
  now: number;
  talk: Talk;
  showAll: boolean;
  onShowAll: (all: boolean) => void;
  picked: string[] | null;
  onPicked: (ids: string[]) => void;
  /** Missing when Claude can't be asked. */
  onAsk?: (a: Attachment) => void;
}

function Comments({ all, open, now, talk, showAll, onShowAll, picked, onPicked, onAsk }: CommentsProps) {
  const theme = useTheme();
  if (all.length === 0) return <Empty icon="comment" label="No comments yet" />;
  const filtered = open.length < all.length;
  const shown = showAll ? all : open;
  return (
    <>
      <View style={styles.row}>
        {filtered &&
          [false, true].map((value) => (
            <Chip key={String(value)} label={value ? `All ${all.length}` : `Open ${open.length}`} on={value === showAll} onPress={() => onShowAll(value)} />
          ))}
        <View style={styles.grow} />
        {onAsk && !picked && shown.length > 1 && <TextButton label="Select" icon="checklist" onPress={() => onPicked([])} />}
      </View>
      {filtered && !showAll && (
        <Text style={[text.small, { color: theme.muted }]}>Open means not resolved on GitHub, plus general comments from other people.</Text>
      )}
      {shown.length === 0 && <Empty icon="check-circle" label="Nothing open" />}
      {shown.map((c) => {
        const attachment = onAsk ? attachConversation(c) : null;
        const on = picked?.includes(c.id) ?? false;
        return (
          <ConversationCard
            key={c.id}
            conversation={c}
            now={now}
            talk={talk}
            onAsk={onAsk && attachment ? () => onAsk(attachment) : undefined}
            pick={picked && attachment ? { on, toggle: () => onPicked(on ? picked.filter((id) => id !== c.id) : [...picked, c.id]) } : undefined}
          />
        );
      })}
    </>
  );
}

interface PickBarProps {
  conversations: Conversation[];
  open: Conversation[];
  picked: string[];
  words: string;
  onPicked: (ids: string[] | null) => void;
  onAsk: (attachments: Attachment[]) => void;
}

/** Takes the place of the Claude bar while the user ticks conversations. */
function PickBar({ conversations, open, picked, words, onPicked, onAsk }: PickBarProps) {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const attach = (list: Conversation[]) => list.map(attachConversation).filter((a) => a !== null);
  const chosen = attach(conversations.filter((c) => picked.includes(c.id)));
  const over = overLimit(words, chosen);
  return (
    <Dock>
      <View style={[styles.row, styles.spread, styles.tall]}>
        <TextButton label="Cancel" onPress={() => onPicked(null)} />
        <TextButton label="Select all open" onPress={() => onPicked(attach(open).map((a) => a.id))} />
      </View>
      {over > 0 && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          Too much for one request, by {over} characters. Untick something and ask about it next.
        </Text>
      )}
      <Button icon="sparkle-fill" label={`Ask ${ai} about ${chosen.length}`} disabled={chosen.length === 0 || over > 0} onPress={() => onAsk(chosen)} />
    </Dock>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12, paddingBottom: 28 },
  headerIcon: { paddingHorizontal: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  tall: { minHeight: 36 },
  spread: { justifyContent: "space-between" },
  grow: { flex: 1 },
  branches: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  mono: { fontFamily: MONO, fontSize: 13, lineHeight: 18 },
  empty: { alignItems: "center", gap: 10, paddingVertical: 48 },
});
