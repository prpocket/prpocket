import * as Crypto from "expo-crypto";
import { useRef, useState } from "react";
import { StyleSheet, Text, TextInput } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { text } from "../ui";
import { ModeChoice, useMode } from "./ModeChoice";
import { againOf } from "./history";
import { ModelChoice, useModel } from "./ModelChoice";
import { type ModelPick, withModel } from "./models";
import { MAX_INSTRUCTION, wantsAnswer } from "./logic";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import type { RunMode, RunView } from "./types";

interface Props {
  run: RunView;
  prId: string;
  /** `again` asks for the same thing once more, instead of answering what came of it. `another` does so next to a change that waits. */
  start: { mode: RunMode; words: string; again?: boolean; another?: boolean; model?: ModelPick };
  onClose: () => void;
  onStarted: (run: RunView) => void;
}

/** Answer Claude about one run. Claude is told what was asked before and what it said. */
export function ReplySheet({ run, prId, start, onClose, onStarted }: Props) {
  const theme = useTheme();
  const [model, setModel] = useModel(start.model);
  const [words, setWords] = useState(start.words);
  // Another try is always at the same change.
  const { mode, guessed, setMode } = useMode(start.another ? "" : words, start.mode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept for the same request, so a retry after a lost answer can't start Claude twice.
  const request = useRef({ text: "", key: "" });

  const { another = false } = start;
  const again = another || start.again === true;
  const freshChecks = again && !run.issue && againOf(run).includeFailures;

  const send = async () => {
    const instruction = words.trim();
    const same = `${mode} ${model} ${instruction}`;
    if (request.current.text !== same) request.current = { text: same, key: Crypto.randomUUID() };
    setBusy(true);
    setError(null);
    try {
      onStarted(
        await prSource.startRun(prId, instruction, request.current.key, {
          mode,
          ...withModel(model),
          ...(another ? { another, includeFailures: freshChecks } : again ? { follows: run.follows, includeFailures: freshChecks } : { follows: run.id }),
          ...(run.issue ? { onIssue: true } : {}),
        }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  };

  const over = words.trim().length - MAX_INSTRUCTION;
  return (
    // Stays open while sending, so the answer is never missed.
    <Sheet title={another ? "Another try" : again ? "Run again" : "Reply to Claude"} onClose={() => !busy && onClose()}>
      {(error || over > 0) && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error ?? `Too long by ${over} characters.`}
        </Text>
      )}
      {!run.readSha && !another && (!again || (start.mode === "change" && wantsAnswer(words))) && <ModeChoice mode={mode} guessed={guessed} onMode={setMode} />}
      <TextInput
        accessibilityLabel={again ? "What Claude is asked" : "Your reply"}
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
      <Text style={[text.small, { color: theme.muted }]}>{another ? ANOTHER : again ? hintAgain(run, mode, freshChecks) : hint(run, mode)}</Text>
      <Button icon="arrow-up" label="Send" busy={busy} disabled={busy || words.trim() === "" || over > 0} onPress={() => void send()} />
    </Sheet>
  );
}

const ANOTHER =
  "Claude starts over and doesn't see its first change, so it may find another way. The first one is kept. Then you compare the two and push the better one. This uses your Claude limits once more.";

function hintAgain(run: RunView, mode: RunMode, freshChecks: boolean): string {
  const start = `These are the words from last time. Change them if you like.${freshChecks ? " Claude also gets what the failing checks say now." : ""}`;
  if (mode === "ask") return `${start} Claude only reads. Anyone who can see your fork can read the answer in the run's log.`;
  return `${start} You review the change before it reaches ${run.issue ? "your branch" : "the PR"}.`;
}

function hint(run: RunView, mode: RunMode): string {
  const before = "Claude knows what you asked before and what it said.";
  if (mode === "ask") return `${before} It only reads now. Anyone who can see your fork can read the answer in the run's log.`;
  if (run.state === "staged") return `${before} It continues from this change. If that fails or you discard it, this change comes back.`;
  return `${before} You review the change before it reaches ${run.issue ? "your branch" : "the PR"}.`;
}

const styles = StyleSheet.create({
  input: { minHeight: 110, fontSize: 18, lineHeight: 25, textAlignVertical: "top", padding: 14, borderWidth: 1.5, borderRadius: 22 },
});
