import * as Crypto from "expo-crypto";
import { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { Icon, SectionTitle, text } from "../ui";
import { issueInstruction, tooLong } from "./issue";
import { plainText } from "./logic";
import { IdeaRow } from "./IdeaRow";
import { issueIdeas } from "./ideas";
import { ModeChoice, useMode } from "./ModeChoice";
import { ModelChoice, useModel } from "./ModelChoice";
import { withModel } from "./models";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import { workName } from "./tickets";
import type { IssueView, RunView } from "./types";

interface Props {
  issue: IssueView;
  onClose: () => void;
  onStarted: (run: RunView) => void;
}

/** Asks Claude to solve an issue, or a question about it. */
export function IssueSheet({ issue, onClose, onStarted }: Props) {
  const theme = useTheme();
  const [model, setModel] = useModel();
  const [words, setWords] = useState("");
  const { mode, guessed, setMode } = useMode(words);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept for the same request, so a retry after a lost answer can't start Claude twice.
  const request = useRef({ text: "", key: "" });

  const comments = issue.comments.filter((c) => !c.isBot && plainText(c.body));
  const instruction = issueInstruction(issue, words, comments.filter((c) => picked.has(c.url)), mode);
  const over = tooLong(instruction);
  const missing = mode === "ask" && words.trim() === "";

  const toggle = (url: string) => {
    const next = new Set(picked);
    if (!next.delete(url)) next.add(url);
    setPicked(next);
  };
  const send = async () => {
    const same = `${mode} ${model} ${instruction}`;
    if (request.current.text !== same) request.current = { text: same, key: Crypto.randomUUID() };
    setBusy(true);
    setError(null);
    try {
      onStarted(await prSource.startRun(issue.id, instruction, request.current.key, { mode, ...withModel(model), onIssue: true }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  };

  return (
    <Sheet title={workName(issue)} onClose={() => !busy && onClose()}>
      {(error || over > 0) && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error ?? `Too long by ${over} characters. Pick fewer comments.`}
        </Text>
      )}
      <ModeChoice mode={mode} guessed={guessed} onMode={setMode} />
      <TextInput
        accessibilityLabel={mode === "ask" ? "Your question" : "Anything Claude should know"}
        multiline
        scrollEnabled={false}
        editable={!busy}
        placeholder={mode === "ask" ? "What do you want to know?" : "Anything Claude should know? (optional)"}
        placeholderTextColor={theme.muted}
        value={words}
        onChangeText={setWords}
        style={[styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.claudeMark }]}
      />
      {words === "" && <IdeaRow ideas={issueIdeas(issue, mode)} onPick={(idea) => setWords(idea.words)} />}
      <ModelChoice model={model} onModel={setModel} disabled={busy} />
      <Button icon="sparkle-fill" label={mode === "ask" ? "Ask Claude" : "Solve with Claude"} busy={busy} disabled={missing || over > 0} onPress={() => void send()} />
      <Text style={[text.small, { color: theme.muted }]}>
        {mode === "ask"
          ? `Claude only reads, on a new branch in ${issue.home?.owner}/${issue.home?.repo}.`
          : `Claude works on a branch in ${issue.home?.owner}/${issue.home?.repo}. You read the change before anything is pushed, and you open the pull request yourself. Anyone can write ${issue.ticket ? "a ticket" : "an issue"}, so read it first.`}
        {" In a public fork, anyone can read the run's log."}
      </Text>
      {comments.length > 0 && <SectionTitle>Add what Claude should see</SectionTitle>}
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
        <Text style={[text.small, { color: theme.muted, fontWeight: "600" }]}>{reading ? "What Claude will be told" : "See what Claude will be told"}</Text>
        {reading && <Text style={[text.small, { color: theme.text }]}>{instruction}</Text>}
      </Pressable>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 90, fontSize: 17, lineHeight: 24, textAlignVertical: "top", padding: 14, borderWidth: 1.5, borderRadius: 22 },
  grow: { flex: 1 },
  comment: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 20, padding: 12 },
  quote: { borderRadius: 18, padding: 12, gap: 6 },
});
