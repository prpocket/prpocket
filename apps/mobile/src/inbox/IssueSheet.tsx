import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useAgent, useSetup } from "../agent";
import { AgentSwitch } from "../AgentSwitch";
import { Button } from "../Button";
import type { TeamView } from "../team/team";
import { TeamChoice, useTeamStart } from "../team/TeamChoice";
import { useTheme } from "../theme";
import { Icon, SectionTitle, text } from "../ui";
import { Composer } from "./Composer";
import { issueInstruction, tooLong } from "./issue";
import { plainText } from "./logic";
import { IdeaRow } from "./IdeaRow";
import { allIssueIdeas } from "./ideas";
import { Sheet } from "./Sheet";
import { workName } from "./tickets";
import type { IssueView, RunView } from "./types";
import { usePicks } from "./usePicks";
import { useReferences } from "./useReferences";
import { useSend } from "./useSend";

interface Props {
  issue: IssueView;
  onClose: () => void;
  onStarted: (run: RunView) => void;
  onTeam: (team: TeamView) => void;
}

/** Asks Claude to solve an issue, or a question about it. */
export function IssueSheet({ issue, onClose, onStarted, onTeam }: Props) {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const [words, setWords] = useState("");
  const setup = useSetup(issue.setup);
  const picks = usePicks(words, { setup });
  const { mode } = picks;
  const team = useTeamStart(mode, issue.setup);
  const { busy, error, sending, send, sendTeam } = useSend();
  const references = useReferences({ setup, workId: issue.id, onIssue: true });
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [reading, setReading] = useState(false);

  const comments = issue.comments.filter((c) => !c.isBot && plainText(c.body));
  const instruction = issueInstruction(issue, words, comments.filter((c) => picked.has(c.url)), mode);
  const over = tooLong(instruction);
  const missing = mode === "ask" && words.trim() === "";

  const toggle = (url: string) => {
    const next = new Set(picked);
    if (!next.delete(url)) next.add(url);
    setPicked(next);
  };
  const start = async () => {
    if (team.on) {
      const started = await sendTeam({ issueId: issue.id, instruction, helpers: team.helpers }, references.items);
      if (started) onTeam(started);
      return;
    }
    const run = await send(issue.id, instruction, { mode, ...(picks.model ? { model: picks.model } : {}), onIssue: true }, references.items);
    if (run) onStarted(run);
  };

  return (
    <Sheet title={workName(issue)} onClose={() => !busy && onClose()}>
      {(error || over > 0) && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error ?? `Too long by ${over} characters. Pick fewer comments.`}
        </Text>
      )}
      <AgentSwitch setup={issue.setup} disabled={busy} />
      <Composer
        tall
        words={words}
        onWords={(next) => {
          setWords(next);
          if (next === "") picks.reset();
        }}
        placeholder={mode === "ask" ? "What do you want to know?" : `Anything ${ai} should know? Or ask something`}
        mode={mode}
        onMode={picks.setMode}
        pick={picks.pick}
        onPick={picks.setPick}
        auto={picks.auto}
        team={team.on}
        references={references}
        sending={sending}
        busy={busy}
      />
      {words === "" && (
        <IdeaRow
          ideas={allIssueIdeas(issue).filter((one) => one.mode === "ask" || one.label !== "Solve it")}
          onPick={(one) => {
            setWords(one.words);
            picks.setMode(one.mode ?? null);
          }}
        />
      )}
      <TeamChoice team={team} workId={issue.id} onIssue busy={busy} inSheet />
      <Button icon={team.on ? "people" : "sparkle-fill"} label={team.on ? "Start the team" : mode === "ask" ? `Ask ${ai}` : `Solve with ${ai}`} busy={busy} disabled={missing || over > 0 || !references.ready || !team.ready} onPress={() => void start()} />
      <Text style={[text.small, { color: theme.muted }]}>
        {team.on
          ? `The team works on a branch in ${issue.home?.owner}/${issue.home?.repo}. You read the change before anything is pushed, and you open the pull request yourself. Anyone can write ${issue.ticket ? "a ticket" : "an issue"}, so read it first.`
          : mode === "ask"
          ? `${ai} works on a new branch in ${issue.home?.owner}/${issue.home?.repo}.`
          : `${ai} works on a branch in ${issue.home?.owner}/${issue.home?.repo}. You read the change before anything is pushed, and you open the pull request yourself. Anyone can write ${issue.ticket ? "a ticket" : "an issue"}, so read it first.`}
        {" In a public fork, anyone can read the run's log."}
      </Text>
      {comments.length > 0 && <SectionTitle>{`Add what ${ai} should see`}</SectionTitle>}
      {comments.map((c) => {
        const on = picked.has(c.url);
        return (
          <Pressable
            key={c.url}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            disabled={busy}
            onPress={() => toggle(c.url)}
            style={[styles.comment, { backgroundColor: theme.card, borderColor: on ? theme.accent : theme.border }]}
          >
            <Icon name={on ? "check-circle-fill" : "circle"} size={20} color={on ? theme.accent : theme.muted} />
            <View style={styles.grow}>
              <Text style={[text.small, { color: theme.text, fontWeight: "600" }]}>{c.author}</Text>
              <Text numberOfLines={3} style={[text.small, { color: theme.muted }]}>
                {plainText(c.body)}
              </Text>
            </View>
          </Pressable>
        );
      })}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: reading }} onPress={() => setReading(!reading)} style={[styles.quote, { backgroundColor: theme.raised }]}>
        <Text style={[text.small, { color: theme.muted, fontWeight: "600" }]}>{reading ? `What ${ai} will be told` : `See what ${ai} will be told`}</Text>
        {reading && <Text style={[text.small, { color: theme.text }]}>{instruction}</Text>}
      </Pressable>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  comment: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 20, padding: 12 },
  quote: { borderRadius: 18, padding: 12, gap: 6 },
});
