import { useState } from "react";
import { Text } from "react-native";

import { useTheme } from "../theme";
import { text } from "../ui";
import { Composer } from "./Composer";
import { againOf } from "./history";
import { useMode } from "./ModeChoice";
import { useModel } from "./ModelChoice";
import { type ModelPick, withModel } from "./models";
import { MAX_INSTRUCTION, wantsAnswer } from "./logic";
import { Sheet } from "./Sheet";
import type { RunMode, RunView } from "./types";
import { useSend } from "./useSend";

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
  const { mode, setMode } = useMode(start.another ? "" : words, start.mode);
  const { busy, error, send } = useSend();

  const { another = false } = start;
  const again = another || start.again === true;
  const freshChecks = again && !run.issue && againOf(run).includeFailures;

  const answer = async () => {
    const started = await send(prId, words.trim(), {
      mode,
      ...withModel(model),
      ...(another ? { another, includeFailures: freshChecks } : again ? { follows: run.follows, includeFailures: freshChecks } : { follows: run.id }),
      ...(run.issue ? { onIssue: true } : {}),
    });
    if (started) onStarted(started);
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
      <Composer
        autoFocus
        tall
        words={words}
        onWords={setWords}
        placeholder={mode === "ask" ? "What do you want to know?" : "Ask something, or say what should be different"}
        mode={mode}
        onMode={run.readSha || another || (again && !(start.mode === "change" && wantsAnswer(words))) ? undefined : setMode}
        pick={model}
        onPick={setModel}
        busy={busy}
        send={{ ready: words.trim() !== "" && over <= 0, onSend: () => void answer() }}
      />
      <Text style={[text.small, { color: theme.muted }]}>{another ? ANOTHER : again ? hintAgain(run, mode, freshChecks) : hint(run, mode)}</Text>
    </Sheet>
  );
}

const ANOTHER =
  "Claude starts over and doesn't see its first change, so it may find another way. The first one is kept. Then you compare the two and push the better one. This uses your Claude limits once more.";

function hintAgain(run: RunView, mode: RunMode, freshChecks: boolean): string {
  const start = `These are the words from last time. Change them if you like.${freshChecks ? " Claude also gets what the failing checks say now." : ""}`;
  if (mode === "ask") return `${start} Anyone who can see your fork can read the answer in the run's log.`;
  return `${start} You review the change before it reaches ${run.issue ? "your branch" : "the PR"}.`;
}

function hint(run: RunView, mode: RunMode): string {
  const before = "Claude knows what you asked before and what it said.";
  if (mode === "ask") return `${before} Anyone who can see your fork can read the answer in the run's log.`;
  if (run.state === "staged") return `${before} It continues from this change. If that fails or you discard it, this change comes back.`;
  return `${before} You review the change before it reaches ${run.issue ? "your branch" : "the PR"}.`;
}
