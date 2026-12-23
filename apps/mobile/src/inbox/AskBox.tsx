import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { useAgent, useSetup } from "../agent";
import { Button } from "../Button";
import { isOver, teamOn, type TeamView } from "../team/team";
import { TeamChoice, useTeamStart } from "../team/TeamChoice";
import { go } from "../go";
import { useMode } from "../mode";
import { fitsMode, worksFor } from "../modes";
import { useTheme } from "../theme";
import { Icon, text, TextButton } from "../ui";
import { type Work, workIn, workLabel } from "./auto";
import { Composer } from "./Composer";
import { IdeaRow } from "./IdeaRow";
import { allIssueIdeas, allPrIdeas } from "./ideas";
import { issueInstruction, tooLong } from "./issue";
import { LinkSheet } from "./LinkSheet";
import { type Attachment, buildInstruction, isActive } from "./logic";
import { planOf } from "./plan";
import { isBare, isWhole, type Pointed, pointedIn, without } from "./pointed";
import { knownNow } from "./remember";
import { groupComments, openConversations } from "./review";
import type { PrSummary, RunView } from "./types";
import { useSharedActivity } from "./useActivity";
import { useSharedInbox } from "./useInbox";
import { useLogin } from "./useLogin";
import { offerOf, usePicks } from "./usePicks";
import { usePointed } from "./usePointed";
import { useReferences } from "./useReferences";
import { useSend } from "./useSend";
import { useWork } from "./useWork";
import { WORK_ICON, WorkSheet } from "./WorkSheet";

const workOf = (kind: Work["kind"]) => ({ id, owner, repo, number, title }: PrSummary): Work => ({ kind, id, owner, repo, number, title });

/** Everything the AI can be asked about, what the mode is about and the most urgent first. `opened`: what the user brought here with a link. */
function useWorks(opened: readonly Work[]): Work[] {
  const { lists } = useSharedInbox();
  const [known] = useState(knownNow);
  const mode = useMode();
  const mine = lists.author.items;
  const review = lists.reviewer.items;
  const issues = known.saved.projects?.issues;
  return useMemo(() => {
    const first = planOf(mine ?? []);
    const all = [
      ...[...first, ...(mine ?? []).filter((pr) => !first.includes(pr))].map(workOf("mine")),
      ...(review ?? []).map(workOf("review")),
      ...(issues ?? []).map((i): Work => ({ kind: "issue", ...i })),
    ];
    return worksFor(mode, [...all, ...opened.filter((o) => !all.some((w) => w.id === o.id))]);
  }, [mode, mine, review, issues, opened]);
}

/** Ask Claude without looking for the page first. What it is about follows the words, until the user chooses. */
export function AskBox({ recent, onStarted, onTeam }: { /** What the newest chat is about. */ recent?: string; onStarted: (run: RunView) => void; onTeam: (team: TeamView) => void }) {
  const { id: agentId, name: ai } = useAgent();
  const merges = agentId === "claude";
  const theme = useTheme();
  const { open: openInbox } = useSharedInbox();
  const { teams } = useSharedActivity();
  const [opened, setOpened] = useState<Work[]>([]);
  const works = useWorks(opened);
  const userMode = useMode();
  const login = useLogin();
  const [turn, setTurn] = useState(0);
  const [words, setWords] = useState("");
  const [own, setOwn] = useState<Attachment[]>([]);
  /** Chosen for these words. */
  const [picked, setPicked] = useState<string | null>(null);
  /** What Claude was asked about last here. */
  const [last, setLast] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [linking, setLinking] = useState(false);
  const { busy, error, sending, send, sendTeam, forgetError } = useSend();
  useFocusEffect(
    useCallback(() => {
      openInbox("author");
      setTurn((n) => n + 1);
    }, [openInbox]),
  );

  const byId = (id: string | null | undefined) => works.find((w) => w.id === id);
  const newest = byId(recent);
  const goesOn = newest && fitsMode(userMode, newest) ? newest : null;
  const work = byId(picked) ?? workIn(words, works) ?? byId(last) ?? goesOn ?? works[0] ?? null;
  const workId = work?.id ?? null;
  const { pr, issue, problem, retry } = useWork(work, turn);
  const open = useMemo(() => (pr ? openConversations(groupComments(pr.threads), login) : []), [pr, login]);
  const offer = useMemo(() => (pr ? offerOf(pr, open, merges) : null), [pr, open, merges]);
  const onAttached = (next: Attachment[]) => {
    // It belongs to this one, whatever the next words name.
    setPicked(workId);
    setOwn(next);
  };
  const readOnly = work?.kind === "review";
  const setup = useSetup((pr ?? issue)?.setup);
  const picks = usePicks(words, { offer, attached: own, onAttached, readOnly, setup });
  const { mode, attached } = picks;
  const team = useTeamStart(mode, (pr ?? issue)?.setup, readOnly);
  const references = useReferences({ readOnly, setup, workId: work?.id, onIssue: work?.kind === "issue" });

  const forgetTask = () => {
    setOwn([]);
    picks.reset();
  };
  const look = usePointed((found, pointed) => {
    setOpened((all) => [found, ...all.filter((w) => w.id !== found.id)]);
    setPicked(found.id);
    setWords((now) => without(now, pointed));
    setLinking(false);
    if (found.id !== work?.id) forgetTask();
  });
  const looking = look.busy === true;
  const fromLink = () => {
    look.forget();
    setLinking(true);
  };
  const sheet = (linking || look.choose) && (
    <LinkSheet
      look={look}
      onClose={() => {
        setLinking(false);
        look.forget();
      }}
    />
  );

  if (!work) {
    return (
      <View style={[styles.note, { backgroundColor: theme.agentSoft }]}>
        <Text style={[text.small, { color: theme.text }]}>
          {userMode === "maintaining"
            ? `${ai} can explain a pull request before you review it. Once one waits for you, you can ask about it here.`
            : `${ai} works on your pull requests and issues. Once you have one, you can ask about it here.`}
        </Text>
        <TextButton icon="link" color={theme.agent} label="Start from a ticket or issue" onPress={fromLink} />
        <TextButton icon="repo" color={theme.agent} label={userMode === "maintaining" ? "Go to your projects" : "Find something to work on"} onPress={() => go("/projects")} />
        {sheet}
      </View>
    );
  }

  const run = (pr ?? issue)?.latestRun;
  const holds = run && isActive(run.state) ? run : null;
  const holder = teamOn(teams, work.id, run);
  const blocked = mode === "change" && (holds !== null || holder !== undefined);
  const instruction = issue ? issueInstruction(issue, words, [], mode) : buildInstruction(words, attached);
  const over = tooLong(instruction);
  const loaded = pr !== undefined || issue !== undefined;
  /** Someone who brought an issue here wants it solved, and needn't say so. */
  const solves = issue !== undefined && mode === "change" && picked === work.id && opened.some((w) => w.id === work.id);
  const ready = loaded && setup?.ready === true && (words.trim() !== "" || solves) && over === 0 && !blocked && !looking && team.ready;

  /** A link that was just pasted is what this is about. */
  const follow = (next: string) => {
    const known = knownNow();
    const seen = [...known.ticketKeys, ...works.flatMap((w) => w.ticket ?? [])];
    const pointed: Pointed | null = pointedIn(next, seen);
    if (!pointed) return look.forget();
    if (pointed.text === look.pointed?.text || !isWhole(pointed, words, next)) return;
    // A key inside of a sentence may only be mentioned. It never takes the place of what the user chose.
    if (isBare(pointed) && (picked !== null || works.some((w) => w.ticket === pointed.key))) return;
    void look.open(pointed);
  };
  const includeFailures = attached.some((a) => a.id === "checks");
  const start = async () => {
    const [started, inTeam] = team.on
      ? [null, await sendTeam({ ...(issue ? { issueId: work.id } : { prId: work.id, includeFailures }), instruction, helpers: team.helpers }, references.items)]
      : [await send(work.id, instruction, { mode, ...(picks.model ? { model: picks.model } : {}), ...(issue ? { onIssue: true } : { includeFailures }) }, references.items), null];
    if (!started && !inTeam) return;
    setLast(work.id);
    setPicked(null);
    setWords("");
    forgetTask();
    references.clear();
    if (inTeam) onTeam(inTeam);
    else if (started) onStarted(started);
  };

  return (
    <View style={styles.all}>
      {look.error && !linking && !look.choose && look.pointed && (
        <View>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {look.error}
          </Text>
          {look.pointed.kind === "ticket" && <Text style={[text.small, { color: theme.muted }]}>You can add a picture of the ticket instead, and say what to do.</Text>}
          <TextButton icon="sync" label="Look again" onPress={() => look.pointed && void look.open(look.pointed)} />
        </View>
      )}
      {(error || problem || over > 0) && (
        <View>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error ?? problem ?? `Too long by ${over} characters.`}
          </Text>
          {!error && problem && <TextButton icon="sync" label="Try again" onPress={retry} />}
        </View>
      )}
      <Composer
        top={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={looking ? "Looking up your link" : `About ${workLabel(work)}, ${work.title}. Change`}
            disabled={busy || looking}
            hitSlop={6}
            onPress={() => setChoosing(true)}
            style={[styles.about, { backgroundColor: theme.agentSoft }]}
          >
            <Icon name={WORK_ICON[work.kind]} size={14} color={theme.agent} />
            <Text numberOfLines={1} style={[text.small, styles.shrink, { color: theme.text }]}>
              <Text style={{ fontWeight: "700", color: theme.agent }}>{looking ? "Looking up your link" : workLabel(work)}</Text>
              {looking ? "" : `  ${work.title}`}
            </Text>
            {(loaded || problem) && !looking ? <Icon name="chevron-down" size={14} color={theme.agent} /> : <ActivityIndicator size="small" color={theme.agent} />}
          </Pressable>
        }
        words={words}
        onWords={(next) => {
          setWords(next);
          forgetError();
          follow(next);
          if (next !== "") return;
          // A clean start, still about the same one unless the next words name another.
          setLast(work.id);
          setPicked(null);
          forgetTask();
        }}
        placeholder={readOnly ? "What do you want to know?" : solves ? "Send to solve it, or say more first" : "Ask something, or say what to change"}
        mode={mode}
        onMode={readOnly ? undefined : picks.setMode}
        pick={picks.pick}
        onPick={picks.setPick}
        auto={picks.auto}
        team={team.on}
        attached={attached}
        onRemove={picks.toggle}
        references={readOnly && references.items.length === 0 ? undefined : references}
        sending={sending}
        busy={busy}
        send={{ ready, onSend: () => void start() }}
      />
      {loaded && !setup?.ready ? (
        <Button agent kind="quiet" icon="tools" label={`Set up ${ai} here first`} onPress={() => go({ pathname: "/setup/[id]", params: { id: work.id, ...(issue ? { issue: "1" } : {}) } })} />
      ) : blocked && (words !== "" || solves) ? (
        <View style={[styles.note, { backgroundColor: theme.notice }]}>
          <Text style={[text.small, { color: theme.onNotice }]}>
            {holds?.state === "staged" && !(holder && !isOver(holder))
              ? `${holder ? "Your team" : ai}'s last change here waits for you. Read it, then push or discard it, before you ask for another.`
              : `${holder ? "A team" : ai} is already ${holder ? "on this" : "changing something here"}. You can still ask a question.`}
          </Text>
          <TextButton icon="eye" color={theme.onNotice} label="Open it" onPress={() => (holder ? go({ pathname: "/team/[id]", params: { id: holder.id } }) : holds && go({ pathname: "/run/[id]", params: { id: holds.id } }))} />
        </View>
      ) : words !== "" || solves ? (
        <TeamChoice team={team} workId={work.id} onIssue={issue !== undefined} busy={busy} />
      ) : null}
      {words === "" && loaded && setup?.ready && (
        <IdeaRow
          ideas={pr ? allPrIdeas(pr, open, holds === null && !holder) : issue ? allIssueIdeas(issue, holds === null && !holder) : []}
          onPick={(idea) => {
            setWords(idea.words);
            onAttached(idea.attach);
            picks.setMode(idea.mode ?? null);
          }}
        />
      )}
      {words === "" && !busy && (
        <View style={styles.start}>
          <TextButton icon="link" label="Start from a ticket or issue" color={theme.agent} onPress={fromLink} />
        </View>
      )}
      {sheet}
      {choosing && (
        <WorkSheet
          works={works}
          chosen={work.id}
          onClose={() => setChoosing(false)}
          onChoose={(next) => {
            setChoosing(false);
            setPicked(next.id);
            if (next.id !== work.id) forgetTask();
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: 10 },
  about: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 7, borderRadius: 999, paddingHorizontal: 12, minHeight: 34, maxWidth: "100%" },
  shrink: { flexShrink: 1 },
  start: { paddingHorizontal: 6, minHeight: 44, justifyContent: "center" },
  note: { borderRadius: 22, padding: 14, gap: 6 },
});
