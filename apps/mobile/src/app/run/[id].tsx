import { router, Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, View } from "react-native";

import type { AgentId } from "../../agents";
import { AgentMark } from "../../AgentMark";
import { AgentScope, ChosenScope, chosenAgent, useAgent } from "../../agent";
import { go } from "../../go";
import { Button } from "../../Button";
import { AnswerReviewers } from "../../inbox/AnswerReviewers";
import { DiffFile } from "../../inbox/Diff";
import { Bubble, EarlierTurns } from "../../inbox/EarlierTurns";
import { againOf } from "../../inbox/history";
import { isFresh } from "../../inbox/known";
import { historyWarning, isActive, mergeNote, onlyAnswered, plainText, runLabel } from "../../inbox/logic";
import { badKey, type ModelPick, modelLabel, onSetupPage, strongerTry } from "../../inbox/models";
import { OtherTry } from "../../inbox/OtherTry";
import { knownNow } from "../../inbox/remember";
import { ReplyPill } from "../../inbox/ReplyPill";
import { ReplySheet } from "../../inbox/ReplySheet";
import { ReportCard } from "../../inbox/ReportCard";
import { Dock } from "../../inbox/DockBar";
import { RunAboutLink, RunExtras } from "../../inbox/RunExtras";
import { SecondOpinion } from "../../inbox/SecondOpinion";
import { prSource } from "../../inbox/source";
import { CommitMessage } from "../../inbox/SquashBranch";
import { Stages } from "../../inbox/Stages";
import type { RunDiff, RunMode, RunView } from "../../inbox/types";
import { canCompare } from "../../inbox/tries";
import { useSeenNews } from "../../inbox/useNews";
import { useElapsed, useRun } from "../../inbox/useRun";
import { markOf } from "../../mark";
import { PageScroll, Screen } from "../../page";
import { CheckCard, TeamLink } from "../../team/RunParts";
import { showHidden } from "../../inbox/visible";
import { useTheme } from "../../theme";
import { Card, Icon, openLink, text, TextButton, Toggle } from "../../ui";

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** One Claude run: what was asked, what changed, and the decision to push it. */
export default function RunScreen() {
  const { id, branch } = useLocalSearchParams<{ id: string; branch?: string }>();
  // Starts over for another run: choosing one of two tries can land on the page that showed the other.
  const [agent, setAgent] = useState<{ of: string; is?: AgentId }>({ of: id, is: chosenAgent() });
  const onAgent = useCallback((is?: AgentId) => setAgent({ of: id, is }), [id]);
  // The page is about whoever did this, whichever AI the user would choose now.
  return (
    <AgentScope agent={agent.is}>
      <Run key={id} id={id} branch={branch} onAgent={onAgent} />
    </AgentScope>
  );
}

function Run({ id, branch, onAgent }: { id: string; branch?: string; onAgent: (agent?: AgentId) => void }) {
  const [known] = useState(knownNow);
  const { name: ai } = useAgent();
  const theme = useTheme();
  const [run, setRun] = useState<RunView | null>(() => {
    const started = known.started.get(id);
    return started && isFresh(started.at, 0, Date.now()) ? started.value : null;
  });
  const [diff, setDiff] = useState<RunDiff | null>(null);
  const [wrap, setWrap] = useState(true);
  const [seenOnGitHub, setSeenOnGitHub] = useState(false);
  const [combine, setCombine] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState<{ to?: RunView; mode: RunMode; words: string; again?: boolean; another?: boolean; model?: ModelPick } | null>(null);
  useRun(run, setRun);

  const load = useCallback(
    () =>
      prSource.getRun(id).then(
        (next) => {
          setRun(next);
          onAgent(next.agent);
          setError(null);
        },
        (e) => setError(message(e)),
      ),
    [id, onAgent],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const staged = run?.state === "staged";
  const aside = run?.state === "aside";
  const loadDiff = useCallback(
    () =>
      prSource.getDiff(id).then(
        (next) => {
          setDiff(next);
          setSeenOnGitHub(false);
          setCombine(next.oneCommit?.wanted === true);
          setError(null);
        },
        (e) => setError(message(e)),
      ),
    [id],
  );
  useEffect(() => {
    if (staged || aside) void loadDiff();
  }, [staged, aside, loadDiff]);

  const working = run !== null && isActive(run.state) && !staged;
  const elapsed = useElapsed(run?.createdAt, working);
  useSeenNews("runId", working ? undefined : run?.id);

  const act = async (work: () => Promise<RunView>, then?: () => void) => {
    setBusy(true);
    setError(null);
    try {
      setRun(await work());
      then?.();
    } catch (e) {
      setError(message(e));
      // The push may have worked even though its answer was lost.
      const now = await prSource.getRun(id).catch(() => null);
      if (now) setRun(now);
      if (now?.state === "confirmed") setError(null);
    } finally {
      setBusy(false);
    }
  };
  const push = (shown: RunDiff) => {
    const one = combine && shown.oneCommit !== undefined;
    const pushedTo = branch ?? run?.branch;
    const target = pushedTo ? showHidden(pushedTo) : run?.issue ? "its branch in your fork" : "the PR branch";
    Alert.alert(
      one ? "Push as one commit?" : run?.issue ? "Push to your branch?" : "Push to the pull request?",
      `This goes to ${target} as you. ${run?.issue ? "You open the pull request after that." : "Maintainers will see it."}${one ? ` ${historyWarning(target)}` : ""}`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: one ? "Replace history" : "Push",
          style: one ? "destructive" : "default",
          onPress: () => void act(() => prSource.confirmRun(id, shown.stagedSha, one)),
        },
      ],
    );
  };
  const discard = () =>
    Alert.alert(working ? `Stop ${ai}?` : "Discard this run?", `${working ? "What it did so far is thrown away. " : staged || aside ? `${ai}'s change is deleted. ` : ""}${aside ? "The other try stays. " : run?.replaces ? "Its earlier change comes back. " : run?.other ? "The other try comes back. " : ""}${run?.issue ? "Nothing is pushed." : "Your pull request stays as it is."}`, [
      { text: working ? "Let it work" : "Keep", style: "cancel" },
      { text: working ? "Stop" : "Discard", style: "destructive", onPress: () => void act(() => prSource.discardRun(id), () => router.back()) },
    ]);

  /** A follow-up only says what to change, so another try starts from what was asked first. */
  const anotherTry = async (from: RunView) => {
    let first = from;
    try {
      for (let i = 0; first.replaces && i < 10; i++) first = await prSource.getRun(first.replaces);
    } catch {
      // The words can still be changed before they are sent.
    }
    setReply({ mode: "change", words: againOf(first).words, another: true });
  };

  const total = (key: "additions" | "deletions") => diff?.files.reduce((sum, f) => sum + f[key], 0) ?? 0;
  const ask = run?.mode === "ask";
  const answered = run !== null && onlyAnswered(run);
  // An older backend doesn't say which PR a run belongs to.
  const canReply = run?.prId !== undefined && (staged || run.state === "answered" || run.state === "confirmed" || run.state === "failed");
  // Then "Run again" is the one way on: its box has the words and the model. An older backend doesn't offer it.
  const repeats = canReply && run.state === "failed" && run.about !== undefined;
  const openRun = (to: string) => router.replace({ pathname: "/run/[id]", params: { id: to, branch } });
  const stronger = run && canReply && !repeats ? strongerTry(run) : null;
  const model = run && modelLabel(run);
  const mustRead = diff?.truncated === true && !seenOnGitHub;

  return (
    <Screen working={working}>
      <Stack.Screen options={{ title: ask ? "Question" : staged || aside ? "Changes" : `${ai} run` }} />
      <PageScroll contentContainerStyle={styles.content}>
        {error && (
          <Card>
            <Text accessibilityRole="alert" style={[text.body, { color: theme.danger }]}>
              {error}
            </Text>
            <TextButton label="Try again" icon="sync" onPress={() => void (staged ? loadDiff() : load())} />
          </Card>
        )}
        {!run && !error && <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading run" />}

        {run && !branch && <RunAboutLink run={run} />}
        {run?.team && <TeamLink id={run.team} />}
        {run && <EarlierTurns run={run} branch={branch} />}
        {run && <Bubble value={run.instruction} />}
        {run && (
          <Card>
            <View style={styles.row}>
              {working ? (
                <AgentMark state={markOf(run.state)} size={26} />
              ) : (
                <Icon
                  name={answered ? "comment-discussion" : run.state === "failed" ? "alert" : run.state === "discarded" ? "trash" : run.state === "replaced" ? "history" : aside ? "git-compare" : "check-circle-fill"}
                  size={20}
                  color={answered ? theme.success : run.state === "failed" ? theme.warning : run.state === "discarded" || run.state === "replaced" || aside ? theme.muted : theme.success}
                />
              )}
              <Text accessibilityLiveRegion="polite" style={[text.strong, styles.grow, { color: theme.text }]}>
                {run.issue && run.state === "confirmed" ? "Pushed to your branch" : runLabel(run)}
              </Text>
              {working && <Text style={[text.small, styles.numbers, { color: theme.muted }]}>{elapsed}</Text>}
            </View>
            {run.stages && (working || run.state === "failed") && <Stages stages={run.stages} />}
            {run.reason && (
              <Text selectable style={[text.body, { color: theme.text }]}>
                {plainText(run.reason)}
              </Text>
            )}
            {run.logUrl && badKey(run) && (
              <TextButton link label="Replace the key" icon="key" onPress={() => openLink(`${run.logUrl!.split("/actions/")[0]}/settings/secrets/actions`)} />
            )}
            {run.state === "failed" && run.prId && onSetupPage(run) && (
              <TextButton label="Open the setup page" icon="tools" onPress={() => go({ pathname: "/setup/[id]", params: { id: run.prId!, ...(run.issue ? { issue: "1" } : {}) } })} />
            )}
            {run.references !== undefined && (
              <Text style={[text.small, { color: theme.muted }]}>{working ? "Your pictures went along. PRPocket deletes them when this ends." : "Your pictures went along. PRPocket has deleted them."}</Text>
            )}
            {model && <Text style={[text.small, { color: theme.muted }]}>Model: {model}</Text>}
            {run.logUrl && <TextButton link label="Run log on GitHub" icon="link-external" onPress={() => openLink(run.logUrl!)} />}
            {run.state === "failed" && run.replaces && <TextButton link label={`Open ${ai}'s earlier change`} icon="history" onPress={() => openRun(run.replaces!)} />}
          </Card>
        )}
        {run?.answer && (
          <Card>
            <View style={styles.row}>
              <AgentMark state="done" size={22} />
              <Text accessibilityRole="header" style={[text.strong, { color: theme.agent }]}>
                {ai}
              </Text>
            </View>
            <Text selectable style={[text.body, { color: theme.text }]}>
              {plainText(run.answer)}
            </Text>
            {run.readSha && (
              <Text style={[text.small, { color: theme.muted }]}>{ai} read commit {run.readSha.slice(0, 7)} and could change nothing. It can be wrong, so read the changes yourself before you decide.</Text>
            )}
          </Card>
        )}
        {run?.report && <ReportCard report={run.report} />}
        {run?.check && <CheckCard check={run.check} />}
        {run && <AnswerReviewers run={run} />}
        {run && <OtherTry run={run} onOpen={openRun} />}
        {canReply && !ask && !repeats && (
          <ChosenScope>
            <ReplyPill onPress={() => setReply({ mode: "change", words: "" })} />
          </ChosenScope>
        )}
        {staged && !run.other && diff && !diff.merge && <TextButton icon="git-compare" label="Ask for another try and compare" onPress={() => void anotherTry(run)} />}
        {stronger && <TextButton icon="zap" label="Try again with a stronger model" onPress={() => setReply({ ...stronger, model: "stronger" })} />}

        {repeats && !badKey(run) && !onSetupPage(run) && <Text style={[text.small, styles.hint, { color: theme.muted }]}>You can change the words or choose a stronger model before it starts again.</Text>}
        {run && (
          <RunExtras
            run={run}
            onAgain={() => setReply({ mode: run.mode ?? "change", words: againOf(run).words, again: true })}
            onDeleted={() => router.back()}
          />
        )}

        {(staged || aside) && !diff && !error && <ActivityIndicator color={theme.accent} accessibilityLabel="Loading changes" />}
        {(staged || aside) && diff && (
          <>
            <View style={[styles.row, styles.summary]}>
              <Text style={[text.strong, styles.grow, { color: theme.text }]}>
                {diff.files.length} {diff.files.length === 1 ? "file" : "files"} {diff.merge ? "to check" : "changed"}{"  "}
                <Text style={{ color: theme.success }}>+{total("additions")}</Text> <Text style={{ color: theme.danger }}>−{total("deletions")}</Text>
              </Text>
              <TextButton label={wrap ? "Scroll lines" : "Wrap lines"} onPress={() => setWrap(!wrap)} />
            </View>
            {diff.merge && (
              <Card>
                <Text style={[text.body, { color: theme.text }]}>{mergeNote(diff.merge, diff.files.length)}</Text>
                <TextButton link label="See everything on GitHub" icon="link-external" onPress={() => openLink(diff.compareUrl)} />
              </Card>
            )}
            {diff.truncated && (
              <View style={[styles.notice, { backgroundColor: theme.notice }]}>
                <Text style={[text.small, { color: theme.onNotice }]}>Not everything fits here. Read the full change on GitHub before pushing.</Text>
                <TextButton
                  link
                  label="Open the full change"
                  icon="link-external"
                  color={theme.onNotice}
                  onPress={() => {
                    setSeenOnGitHub(true);
                    openLink(diff.compareUrl);
                  }}
                />
              </View>
            )}
            {diff.files.map((file) => (
              <DiffFile key={file.path} file={file} wrap={wrap} />
            ))}
            {staged && run.prId && (
              <ChosenScope>
                <SecondOpinion
                  key={run.id}
                  run={run}
                  prId={run.prId}
                  onOpen={(question) => go({ pathname: "/run/[id]", params: { id: question.id, branch } })}
                  onFix={(question) => setReply({ to: question, mode: "change", words: "Fix the problems you found." })}
                />
              </ChosenScope>
            )}
            {diff.message && !(combine && diff.oneCommit) && (
              <Card>
                <CommitMessage value={diff.message} />
              </Card>
            )}
            {staged && diff.oneCommit && (
              <Card>
                <View style={[styles.row, styles.tall]}>
                  <Text style={[text.strong, styles.grow, { color: theme.text }]}>Keep it to one commit</Text>
                  <Toggle label="Keep it to one commit" value={combine} onValueChange={setCombine} disabled={busy} />
                </View>
                <Text style={[text.small, { color: theme.muted }]}>
                  {diff.oneCommit.wanted ? "This project asks for one commit per pull request." : "Optional."} A normal push would leave {diff.oneCommit.commits}.
                </Text>
                {combine && <CommitMessage value={diff.oneCommit.message} />}
              </Card>
            )}
          </>
        )}
      </PageScroll>

      {run && isActive(run.state) && (
        <Dock row>
          <Button kind="quiet" icon={working ? "square-fill" : "trash"} label={working ? "Stop" : "Discard"} fill disabled={busy} onPress={discard} />
          {staged && <Button icon="git-commit" label={run.issue ? "Push" : "Push to PR"} fill busy={busy} disabled={!diff || mustRead} onPress={() => push(diff!)} />}
        </Dock>
      )}
      {aside && (
        <Dock row>
          <Button kind="quiet" icon="trash" label="Discard" fill disabled={busy} onPress={discard} />
          {(!run.other || canCompare(run)) && <Button icon="check" label="Use this one" fill busy={busy} onPress={() => void act(() => prSource.keepRun(id))} />}
        </Dock>
      )}
      {ask && canReply && !repeats && (
        <Dock row>
          <ChosenScope>
            <ReplyPill fill onPress={() => setReply({ mode: run.readSha ? "ask" : "change", words: "" })} />
          </ChosenScope>
          {run.state === "answered" && !run.readSha && <Button icon="pencil" label="Do it" fill onPress={() => setReply({ mode: "change", words: "Make the change you described." })} />}
        </Dock>
      )}
      {reply && run?.prId && (
        <ChosenScope>
          <ReplySheet
            run={reply.to ?? run}
            prId={run.prId}
            start={reply}
            onClose={() => setReply(null)}
            onStarted={(started) => {
              setReply(null);
              openRun(started.id);
            }}
          />
        </ChosenScope>
      )}
      {run?.state === "confirmed" && (
        <Dock row>
          {run.issue && run.prId ? (
            <Button icon="git-pull-request" label="Next: the pull request" fill onPress={() => router.dismissTo({ pathname: "/issue/[id]", params: { id: run.prId! } })} />
          ) : (
            <Button label="Back to the pull request" fill onPress={() => (run.prId ? router.dismissTo({ pathname: "/pr/[id]", params: { id: run.prId } }) : router.back())} />
          )}
        </Dock>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, gap: 12, paddingBottom: 28 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
  hint: { paddingHorizontal: 4 },
  tall: { minHeight: 44 },
  numbers: { fontVariant: ["tabular-nums"] },
  summary: { paddingHorizontal: 4, paddingTop: 4 },
  notice: { borderRadius: 22, padding: 14, gap: 8 },
});
