import { useEffect, useRef, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { useAgent } from "../agent";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { MONO, useTheme } from "../theme";
import { Card, Icon, openLink, text, TextButton, Toggle } from "../ui";
import { type Answer, confirmAnswers, conversations, type Draft, draftFor, isReady, isUnclear, quotesSomething, saysUndone, sendAnswers, toAnswer } from "./answers";
import { MAX_COMMENT } from "./edit";
import { ApiError } from "./http";
import { type Known, isFresh } from "./known";
import { lacksAccess } from "./manage";
import { knownNow } from "./remember";
import { prSource } from "./source";
import type { PrDetail, RunView } from "./types";
import { useLogin } from "./useLogin";
import { showHidden } from "./visible";

/** The pushed change, and the earlier ones it builds on: their reviewers are waiting too. */
async function withEarlier(run: RunView): Promise<RunView[]> {
  const all = [run];
  while (all[all.length - 1].replaces && all.length < 10) all.push(await prSource.getRun(all[all.length - 1].replaces!));
  return all;
}

/** What was posted, or may have been, since the app was opened. GitHub can take a moment to show it. */
const sent = new Set<string>();
const sentKey = (run: RunView, thread: string) => `${run.id}:${thread}`;

interface Found {
  pr: PrDetail;
  answers: Answer[];
  undone: boolean;
}

/** Null when there is nobody to answer. `before`: the PR's commit before the push, when it happened just now. */
async function look(known: Known, run: RunView, prId: string, login: string, before: string | undefined): Promise<(Found & { sha?: string }) | null> {
  const runs = await withEarlier(run);
  if (!runs.some((r) => quotesSomething(r.instruction))) return null;
  const seen = known.prs.get(prId);
  let pr = seen?.value;
  if (!seen || !pr || !isFresh(seen.at, known.wroteAt, Date.now())) {
    const read = await known.pulls.ask(prId, known.wroteAt, () => prSource.get(prId));
    known.sawPull(read.value, read.at);
    pr = read.value;
  }
  if (lacksAccess(pr)) return null;
  const answers = toAnswer(runs, pr, login).filter((a) => !sent.has(sentKey(run, a.thread)));
  return answers.length === 0 ? null : { pr, answers, undone: saysUndone(runs), ...(before && pr.headSha !== before ? { sha: pr.headSha } : {}) };
}

/** After a push: tells the reviewers whose comments it was about, all in one go. Shows nothing until then. */
export function AnswerReviewers({ run }: { run: RunView }) {
  const [known] = useState(knownNow);
  // Only a push made on this page is certain to be the newest commit.
  const [before] = useState(() => (run.state === "staged" && run.prId ? known.prs.get(run.prId)?.value.headSha : undefined));
  const login = useLogin();
  const { name: ai } = useAgent();
  const { signOut } = useAuth();
  const theme = useTheme();
  const [found, setFound] = useState<Found | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [tries, setTries] = useState(0);
  // A double tap can open the question twice, and both can be answered with yes.
  const sending = useRef(false);
  const pushed = run.state === "confirmed" && run.mode !== "ask" && !run.issue;
  const { prId } = run;

  useEffect(() => {
    if (!pushed || !prId || !login) return;
    let stopped = false;
    look(known, run, prId, login, before).then(
      (next) => {
        if (stopped) return;
        setProblem(null);
        setFound(next);
        setDrafts(Object.fromEntries((next?.answers ?? []).map((a) => [a.thread, draftFor(a, next?.sha)])));
      },
      (e: unknown) => {
        // A closed pull request can't be read anymore, and nobody waits there.
        if (!stopped && !(e instanceof ApiError && e.code === "not_found")) setProblem(e instanceof Error ? e.message : "Something went wrong.");
      },
    );
    return () => {
      stopped = true;
    };
    // Looked up once: reading it again would take away what the user is writing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushed, prId, login, tries]);

  if (!pushed || !prId) return null;
  if (problem) {
    return quotesSomething(run.instruction) ? (
      <Card>
        <Text style={[text.small, { color: theme.muted }]}>Could not look up which conversations this answers. {problem}</Text>
        <TextButton label="Try again" icon="sync" onPress={() => setTries(tries + 1)} />
      </Card>
    ) : null;
  }
  if (!found) return null;

  const { pr, answers, undone } = found;
  const change = (thread: string, to: Partial<Draft>) => setDrafts((all) => ({ ...all, [thread]: { ...all[thread], ...to } }));
  const ready = answers.flatMap(({ thread }) => (isReady(drafts[thread]) ? [{ thread, draft: drafts[thread] }] : []));
  const allDone = answers.every((a) => drafts[a.thread].done);
  const onlyResolve = ready.length > 0 && ready.every(({ draft }) => draft.replied);

  const send = async () => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    for (const { thread } of ready) sent.add(sentKey(run, thread));
    const waiting = new Set(ready.map((r) => r.thread));
    await sendAnswers(prSource, prId, ready, (thread, draft, e) => {
      waiting.delete(thread);
      if (!draft.replied && !isUnclear(e)) sent.delete(sentKey(run, thread));
      change(thread, draft);
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
    });
    for (const thread of waiting) sent.delete(sentKey(run, thread));
    sending.current = false;
    setBusy(false);
  };
  const confirm = () => {
    const { title, message, action } = confirmAnswers(ready.map((r) => r.draft), pr);
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel" },
      { text: action, onPress: () => void send() },
    ]);
  };

  return (
    <Card>
      <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[text.strong, { color: theme.text }]}>
        {allDone ? "The reviewers have your answer" : "Answer the reviewers"}
      </Text>
      {!allDone && <Text style={[text.small, { color: theme.muted }]}>Your change is pushed. These conversations it was about are still open.</Text>}
      {undone && !allDone && <Text style={[text.small, { color: theme.text }]}>{ai}&apos;s report lists something it didn&apos;t finish. Read it before you say that all is done.</Text>}
      {answers.map((a) => (
        <Row key={a.thread} answer={a} draft={drafts[a.thread]} busy={busy} onChange={(to) => change(a.thread, to)} />
      ))}
      {!allDone && (
        <Button
          icon={onlyResolve ? "check-circle" : "reply"}
          label={ready.length === 0 ? "Choose a conversation" : `${onlyResolve ? "Resolve" : "Reply to"} ${conversations(ready.length)}`}
          busy={busy}
          disabled={ready.length === 0 || ready.some(({ draft }) => !draft.words.trim())}
          onPress={confirm}
        />
      )}
    </Card>
  );
}

function Row({ answer, draft, busy, onChange }: { answer: Answer; draft: Draft; busy: boolean; onChange: (to: Partial<Draft>) => void }) {
  const theme = useTheme();
  const { name: ai } = useAgent();
  const { path, line, author, quote, url, canResolve, undone } = answer;
  const { on, words, resolve, replied, done, error } = draft;
  const place = `${showHidden(path.split("/").pop() ?? path)}${line ? `:${line}` : ""}`;
  return (
    <View style={[styles.item, { borderColor: theme.border }]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: on || done === true, disabled: busy || done }}
        accessibilityLabel={`${done ? "Answered: " : ""}${author} on ${place}: ${quote.slice(0, 200)}`}
        disabled={busy || done}
        onPress={() => onChange({ on: !on })}
        style={styles.pick}
      >
        <Icon name={on || done ? "check-circle-fill" : "circle"} size={22} color={done ? theme.success : on ? theme.accent : theme.muted} />
        <View style={styles.grow}>
          <Text numberOfLines={1} style={[text.small, { color: theme.muted }]}>
            {author} on <Text style={styles.path}>{place}</Text>
          </Text>
          <Text numberOfLines={3} style={[text.small, { color: theme.text }]}>
            {quote || "(no readable text)"}
          </Text>
        </View>
      </Pressable>
      {done && <Text style={[text.small, { color: theme.success }]}>{resolve ? "Replied and resolved" : "Replied"}</Text>}
      {undone && !on && !done && !error && <Text style={[text.small, { color: theme.muted }]}>{ai}&apos;s report seems to say that this isn&apos;t finished.</Text>}
      {error && (
        <>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error}
          </Text>
          <TextButton link label="Open on GitHub" icon="link-external" onPress={() => openLink(url)} />
        </>
      )}
      {on && !done && (
        <>
          {!replied && (
            <TextInput
              accessibilityLabel={`Your reply to ${author}`}
              multiline
              scrollEnabled={false}
              editable={!busy}
              maxLength={MAX_COMMENT}
              placeholder="Write a reply"
              placeholderTextColor={theme.muted}
              value={words}
              onChangeText={(next) => onChange({ words: next })}
              style={[styles.input, { color: theme.text, backgroundColor: theme.raised, borderColor: theme.border }]}
            />
          )}
          {canResolve && !replied && (
            <View style={styles.resolve}>
              <Text style={[text.small, styles.grow, { color: theme.text }]}>Also resolve it</Text>
              <Toggle label={`Also resolve the conversation with ${author} on ${place}`} value={resolve} onValueChange={(next) => onChange({ resolve: next })} disabled={busy} />
            </View>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  item: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 10 },
  pick: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  grow: { flex: 1 },
  path: { fontFamily: MONO, fontSize: 13 },
  input: { minHeight: 48, fontSize: 16, lineHeight: 22, textAlignVertical: "top", paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderRadius: 22 },
  resolve: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
});
