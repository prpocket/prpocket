import * as Crypto from "expo-crypto";
import { useRef, useState } from "react";
import { StyleSheet, Text, TextInput } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { text } from "../ui";
import { ModeChoice } from "./ModeChoice";
import { ModelChoice, useModel } from "./ModelChoice";
import { type ModelPick, withModel } from "./models";
import { MAX_INSTRUCTION } from "./logic";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import type { RunMode, RunView } from "./types";

interface Props {
  run: RunView;
  prId: string;
  start: { mode: RunMode; words: string; model?: ModelPick };
  onClose: () => void;
  onStarted: (run: RunView) => void;
}

/** Answer Claude about one run. Claude is told what was asked before and what it said. */
export function ReplySheet({ run, prId, start, onClose, onStarted }: Props) {
  const theme = useTheme();
  const [mode, setMode] = useState(start.mode);
  const [model, setModel] = useModel(start.model);
  const [words, setWords] = useState(start.words);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept for the same request, so a retry after a lost answer can't start Claude twice.
  const request = useRef({ text: "", key: "" });

  const send = async () => {
    const instruction = words.trim();
    const same = `${mode} ${model} ${instruction}`;
    if (request.current.text !== same) request.current = { text: same, key: Crypto.randomUUID() };
    setBusy(true);
    setError(null);
    try {
      onStarted(await prSource.startRun(prId, instruction, request.current.key, { mode, ...withModel(model), follows: run.id, ...(run.issue ? { onIssue: true } : {}) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  };

  const over = words.trim().length - MAX_INSTRUCTION;
  return (
    <Sheet title="Reply to Claude" onClose={onClose}>
      {(error || over > 0) && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error ?? `Too long by ${over} characters.`}
        </Text>
      )}
      {!run.readSha && <ModeChoice mode={mode} onMode={setMode} />}
      <TextInput
        accessibilityLabel="Your reply"
        autoFocus
        multiline
        scrollEnabled={false}
        placeholder={mode === "ask" ? "What do you want to know?" : "What should be different?"}
        placeholderTextColor={theme.muted}
        value={words}
        onChangeText={setWords}
        style={[styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.accent }]}
      />
      <ModelChoice model={model} onModel={setModel} disabled={busy} />
      <Text style={[text.small, { color: theme.muted }]}>{hint(run, mode)}</Text>
      <Button icon="arrow-up" label="Send" busy={busy} disabled={busy || words.trim() === "" || over > 0} onPress={() => void send()} />
    </Sheet>
  );
}

function hint(run: RunView, mode: RunMode): string {
  const before = "Claude knows what you asked before and what it said.";
  if (mode === "ask") return `${before} It only reads now. Anyone who can see your fork can read the answer in the run's log.`;
  if (run.state === "staged") return `${before} It continues from this change. If that fails or you discard it, this change comes back.`;
  return `${before} You review the change before it reaches ${run.issue ? "your branch" : "the PR"}.`;
}

const styles = StyleSheet.create({
  input: { minHeight: 110, fontSize: 18, lineHeight: 25, textAlignVertical: "top", padding: 14, borderWidth: 1.5, borderRadius: 18 },
});
