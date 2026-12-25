import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useAgent, useSetup } from "../agent";
import { AgentSwitch } from "../AgentSwitch";
import { Button } from "../Button";
import type { TeamView } from "../team/team";
import { TeamChoice, useTeamStart } from "../team/TeamChoice";
import { useTheme } from "../theme";
import { Icon, SectionTitle, text, TextButton } from "../ui";
import { Composer } from "./Composer";
import { type Attachment, buildInstruction, plainText, timeAgo } from "./logic";
import { IdeaRow } from "./IdeaRow";
import { allPrIdeas } from "./ideas";
import { attachConversation, type Conversation, openConversations, overLimit } from "./review";
import { Sheet } from "./Sheet";
import type { PrDetail, RunView } from "./types";
import { useLogin } from "./useLogin";
import { offerOf, usePicks } from "./usePicks";
import { useReferences } from "./useReferences";
import { useSend } from "./useSend";

interface Props {
  pr: PrDetail;
  conversations: Conversation[];
  now: number;
  words: string;
  attached: Attachment[];
  onWords: (words: string) => void;
  onAttached: (attached: Attachment[]) => void;
  onClose: () => void;
  onStarted: (run: RunView) => void;
  onTeam: (team: TeamView) => void;
}

const RECENT = 15;

/** Write what Claude should do. What it needs to see is worked out from the words, and can be picked. */
export function AskSheet({ pr, conversations, now, words, attached: given, onWords, onAttached, onClose, onStarted, onTeam }: Props) {
  const { id: agentId, name: ai, limits } = useAgent();
  const merges = agentId === "claude";
  // It was attached for Claude, before the user changed to one that can't resolve it.
  const own = useMemo(() => (merges ? given : given.filter((a) => a.id !== "conflict")), [given, merges]);
  const theme = useTheme();
  const { busy, error, sending, send, sendTeam } = useSend();
  const [preview, setPreview] = useState(false);
  // Someone else's branch can only be asked about.
  const readOnly = pr.role === "reviewer";
  const login = useLogin();
  const open = useMemo(() => openConversations(conversations, login), [conversations, login]);
  const offer = useMemo(() => offerOf(pr, open, merges), [pr, open, merges]);
  const picks = usePicks(words, { offer, attached: own, onAttached, readOnly, setup: pr.setup });
  const { mode, attached, toggle } = picks;
  const team = useTeamStart(mode, pr.setup, readOnly);
  const references = useReferences({ readOnly, setup: useSetup(pr.setup), workId: pr.id });
  const home = pr.home ?? pr.head;

  const instruction = buildInstruction(words, attached);
  const over = overLimit(words, attached);
  const canSend = (mode === "ask" ? words.trim() !== "" : instruction !== "") && over === 0;
  const has = (id: string) => attached.some((a) => a.id === id);
  const quick = [offer.checks, offer.conflict].filter((a) => a !== null);
  const comments = conversations
    .flatMap((c) => {
      const attachment = attachConversation(c);
      return attachment ? [{ attachment, last: c.comments[c.comments.length - 1] }] : [];
    })
    .slice(0, RECENT);

  const start = async () => {
    if (team.on) {
      const started = await sendTeam({ prId: pr.id, instruction, helpers: team.helpers, includeFailures: has("checks") }, references.items);
      if (started) onTeam(started);
      return;
    }
    const run = await send(pr.id, instruction, { mode, ...(picks.model ? { model: picks.model } : {}), includeFailures: has("checks") }, references.items);
    if (run) onStarted(run);
  };
  const write = (next: string) => {
    onWords(next);
    if (next === "" && own.length === 0) picks.reset();
  };

  return (
    // Stays open while sending, so the answer is never missed.
    <Sheet title={`Ask ${ai}`} onClose={() => !busy && onClose()}>
      {error && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error}
        </Text>
      )}
      <AgentSwitch setup={pr.setup} disabled={busy} />
      <Composer
        autoFocus
        tall
        words={words}
        onWords={write}
        placeholder={readOnly ? "What do you want to know?" : "Ask something, or say what to change"}
        mode={mode}
        onMode={readOnly ? undefined : picks.setMode}
        pick={picks.pick}
        onPick={picks.setPick}
        auto={picks.auto}
        team={team.on}
        attached={attached}
        onRemove={toggle}
        references={readOnly ? undefined : references}
        sending={sending}
        busy={busy}
        send={{ ready: canSend && team.ready, onSend: () => void start() }}
      />
      {(words !== "" || attached.length > 0) && <TeamChoice team={team} workId={pr.id} busy={busy} inSheet />}
      {team.on && <Button icon="people" label="Start the team" busy={busy} disabled={!canSend || !team.ready || !references.ready} onPress={() => void start()} />}
      {words === "" && attached.length === 0 && (
        <IdeaRow
          ideas={allPrIdeas(pr, open)}
          onPick={(idea) => {
            onWords(idea.words);
            onAttached(idea.attach);
            picks.setMode(idea.mode ?? null);
          }}
        />
      )}
      {over > 0 && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          Too long by {over} characters. Remove something you attached, and ask about it next.
        </Text>
      )}
      <View style={styles.hint}>
        <Icon name="shield-check" color={theme.muted} />
        <Text style={[text.small, styles.grow, { color: theme.muted }]}>
          {mode === "ask"
            ? `Anyone who can see ${home.owner}/${home.repo} can read the answer in the run's log.`
            : `Runs in ${pr.head.owner}/${pr.head.repo}.${team.on ? "" : ` Uses your ${limits}.`}`}
        </Text>
      </View>

      {(quick.length > 0 || comments.length > 0) && <SectionTitle>{`Add what ${ai} should see`}</SectionTitle>}
      {quick.map((a) => (
        <Choice key={a.id} title={a.title} detail={a.id === "checks" ? `${a.text}. ${ai} also gets the error output.` : a.text} on={has(a.id)} onPress={() => toggle(a)} />
      ))}
      {comments.map(({ attachment: a, last }) => (
        <Choice key={a.id} title={a.title} when={timeAgo(last.at, now)} detail={a.title.startsWith(last.author.replace(/\[bot\]$/, "")) ? plainText(last.body) : `${last.author}: ${plainText(last.body)}`} on={has(a.id)} onPress={() => toggle(a)} />
      ))}

      {attached.length > 0 && (
        <>
          <TextButton
            label={preview ? `Hide what ${ai} gets` : `See exactly what ${ai} gets`}
            icon="eye"
            onPress={() => setPreview(!preview)}
          />
          {preview && (
            <Text selectable style={[text.small, styles.preview, { color: theme.text, backgroundColor: theme.raised }]}>
              {instruction}
            </Text>
          )}
        </>
      )}
    </Sheet>
  );
}

function Choice(props: { title: string; detail: string; when?: string; on: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: props.on }}
      onPress={props.onPress}
      style={[styles.choice, { backgroundColor: theme.card, borderColor: props.on ? theme.accent : theme.border }]}
    >
      <Icon name={props.on ? "check-circle-fill" : "circle"} size={20} color={props.on ? theme.accent : theme.muted} />
      <View style={styles.grow}>
        <View style={styles.choiceTop}>
          <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.text, fontWeight: "600" }]}>
            {props.title}
          </Text>
          {props.when && <Text style={[text.small, { color: theme.muted }]}>{props.when}</Text>}
        </View>
        <Text numberOfLines={2} style={[text.small, { color: theme.muted }]}>
          {props.detail}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hint: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
  grow: { flex: 1 },
  choice: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 20, padding: 12 },
  choiceTop: { flexDirection: "row", gap: 8 },
  preview: { borderRadius: 18, padding: 12, overflow: "hidden" },
});
