import { usePathname } from "expo-router";
import { useEffect, useState } from "react";
import { Text } from "react-native";

import { type Agent, type AgentId, AGENT_LIST, AGENTS, agentOf, rivalOf, setupFor } from "../agents";
import { AgentScope, useAgent } from "../agent";
import { go } from "../go";
import { Segmented } from "../Segmented";
import { useTheme } from "../theme";
import { Card, text, TextButton } from "../ui";
import { Composer } from "./Composer";
import { againOf } from "./history";
import { useMode } from "./ModeChoice";
import { useModel } from "./ModelChoice";
import { type ModelPick, withModel } from "./models";
import { MAX_INSTRUCTION, wantsAnswer } from "./logic";
import { knownNow } from "./remember";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import type { RunMode, RunView, SetupReport } from "./types";
import { useReferences } from "./useReferences";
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
  const { another = false } = start;
  const chosen = useAgent();
  const setup = useSetupOf(run, prId, another);
  const [picked, setPicked] = useState<AgentId | null>(null);
  // Another try is most useful by another AI. Everything else goes to the one the user chose.
  const agent = another ? AGENTS[picked ?? rivalOf(agentOf(run).id, chosen.id, setup)] : chosen;
  const here = setup && setupFor(setup, agent.id);
  const blocked = another && here?.ready === false;
  const { name: ai } = agent;
  const theme = useTheme();
  const [model, setModel] = useModel(start.model);
  const [words, setWords] = useState(start.words);
  // Another try is always at the same change.
  const { mode, setMode } = useMode(start.another ? "" : words, start.mode);
  const { busy, error, sending, send } = useSend();
  const readOnly = run.readSha !== undefined;
  const references = useReferences({ readOnly, setup: here, workId: prId, onIssue: run.issue !== undefined });

  const again = another || start.again === true;
  const freshChecks = again && !run.issue && againOf(run).includeFailures;

  const answer = async () => {
    // What is read about the repository meanwhile must not give a retry to another AI.
    setPicked(agent.id);
    const started = await send(prId, words.trim(), {
      mode,
      ...withModel(model),
      ...(another ? { another, agent: agent.id, includeFailures: freshChecks } : again ? { follows: run.follows, includeFailures: freshChecks } : { follows: run.id }),
      ...(run.issue ? { onIssue: true } : {}),
    }, references.items);
    if (started) onStarted(started);
  };

  const over = words.trim().length - MAX_INSTRUCTION;
  return (
    // Stays open while sending, so the answer is never missed.
    <Sheet title={another ? "Another try" : again ? "Run again" : `Reply to ${ai}`} onClose={() => !busy && onClose()}>
      {(error || over > 0) && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error ?? `Too long by ${over} characters.`}
        </Text>
      )}
      {another && (
        <Segmented
          role="radio"
          label="Which AI does the other try"
          options={AGENT_LIST.map(({ id, name, price }) => ({ key: id, label: name, hint: price }))}
          value={agent.id}
          onChange={setPicked}
          disabled={busy}
        />
      )}
      {blocked && (
        <Card>
          <Text accessibilityLiveRegion="polite" style={[text.body, { color: theme.text }]}>
            {notReady(agent, here)}
          </Text>
          <TextButton label="Open the setup page" icon="tools" onPress={() => go({ pathname: "/setup/[id]", params: { id: prId, ...(run.issue ? { issue: "1" } : {}) } })} />
        </Card>
      )}
      <AgentScope agent={agent.id}>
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
          references={readOnly ? undefined : references}
          sending={sending}
          busy={busy}
          send={{ ready: words.trim() !== "" && over <= 0 && !blocked, onSend: () => void answer() }}
        />
      </AgentScope>
      <Text style={[text.small, { color: theme.muted }]}>
        {another ? anotherHint(agent, agentOf(run)) : again ? hintAgain(ai, run, mode, freshChecks) : hint(ai, run, mode)}
        {run.references ? " The pictures from last time are deleted, so add them again if they still matter." : ""}
      </Text>
    </Sheet>
  );
}

/** How far the repository is, from what the page about it read a moment ago. For `another` it is read again, also when the user comes back from the setup page. */
function useSetupOf(run: RunView, prId: string, another: boolean): SetupReport | undefined {
  const onIssue = run.issue !== undefined;
  const [setup, setSetup] = useState<SetupReport | undefined>(() => (onIssue ? knownNow().issues : knownNow().prs).get(prId)?.value.setup);
  const page = usePathname();
  const [home] = useState(page);
  const showing = page === home;
  useEffect(() => {
    if (!another || !showing) return;
    let current = true;
    const read: Promise<{ setup: SetupReport }> = onIssue ? prSource.getIssue(prId) : prSource.get(prId);
    read.then(
      (found) => current && setSetup(found.setup),
      // The server checks it once more, and says what is missing.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [another, showing, onIssue, prId]);
  return setup;
}

/** Why this AI can't start here. Mostly, its key is missing. */
const notReady = ({ name: ai }: Agent, here: SetupReport | undefined): string =>
  `${ai} ${here?.checks.some((c) => c.id === "secret" && c.status === "missing") ? "has no key" : "isn't ready"} in this repository yet. Choose ${ai} on the setup page to see what to do, or pick another AI here.`;

const anotherHint = ({ id, name: ai, limits }: Agent, first: Agent): string =>
  `${ai} starts over and doesn't see ${id === first.id ? "the first" : `${first.name}'s`} change, so it may find another way. The first one is kept. Then you compare the two and push the better one. This uses your ${limits}${id === first.id ? " once more" : ""}.`;

function hintAgain(ai: string, run: RunView, mode: RunMode, freshChecks: boolean): string {
  const start = `These are the words from last time. Change them if you like.${freshChecks ? ` ${ai} also gets what the failing checks say now.` : ""}`;
  if (mode === "ask") return `${start} Anyone who can see your fork can read the answer in the run's log.`;
  return `${start} You review the change before it reaches ${run.issue ? "your branch" : "the PR"}.`;
}

function hint(ai: string, run: RunView, mode: RunMode): string {
  const before = `${ai} knows what you asked before and what was answered.`;
  if (mode === "ask") return `${before} Anyone who can see your fork can read the answer in the run's log.`;
  if (run.state === "staged") return `${before} It continues from this change. If that fails or you discard it, this change comes back.`;
  return `${before} You review the change before it reaches ${run.issue ? "your branch" : "the PR"}.`;
}
