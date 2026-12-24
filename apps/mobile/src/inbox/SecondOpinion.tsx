import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useAgent } from "../agent";
import { AgentMark } from "../AgentMark";
import { Button } from "../Button";
import { markOf } from "../mark";
import { useTheme } from "../theme";
import { Card, text, TextButton } from "../ui";
import { isActive, plainText, runLabel } from "./logic";
import { isOpinion, modelLabel, SECOND_OPINION } from "./models";
import { StartSheet } from "./StartSheet";
import type { RunView } from "./types";
import { useRun } from "./useRun";

interface Props {
  /** A finished change that was not pushed yet. */
  run: RunView;
  prId: string;
  onOpen: (question: RunView) => void;
  /** Asks Claude to act on its answer. */
  onFix: (question: RunView) => void;
}

/** Under a change: the last question about it, and asking Claude to look at its own work critically. */
export function SecondOpinion({ run, prId, onOpen, onFix }: Props) {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const [latest, setLatest] = useState<RunView | null>(null);
  const [asking, setAsking] = useState(false);
  const question = latest ?? run.question ?? null;
  useRun(question, setLatest);

  const opinion = question !== null && isOpinion(question);
  const working = question !== null && isActive(question.state);
  const model = question && modelLabel(question);
  return (
    <Card>
      <View style={styles.row}>
        <AgentMark state={question ? markOf(question.state) : "idle"} size={22} />
        <Text accessibilityRole="header" style={[text.strong, styles.grow, { color: theme.text }]}>
          {question?.team ? "What the Reviewer said" : question && !opinion ? "Your last question" : "Second opinion"}
        </Text>
        {model && <Text style={[text.small, { color: theme.muted }]}>{model}</Text>}
      </View>
      {question ? (
        <>
          {!opinion && !question.team && (
            <Text numberOfLines={2} style={[text.small, { color: theme.muted }]}>
              {question.instruction}
            </Text>
          )}
          <Text selectable accessibilityLiveRegion="polite" style={[text.body, { color: theme.text }]}>
            {question.answer ? plainText(question.answer) : question.reason ? plainText(question.reason) : runLabel(question)}
          </Text>
          <TextButton label="Open this answer" icon="chevron-right" onPress={() => onOpen(question)} />
        </>
      ) : (
        <Text style={[text.small, { color: theme.muted }]}>{ai} reads the change again as a strict reviewer, before you push it. It changes nothing.</Text>
      )}
      {opinion && question.state === "answered" && <Button kind="quiet" icon="pencil" label="Fix what it found" onPress={() => onFix(question)} />}
      {!working && !(opinion && question.state === "answered") && (
        <Button kind="quiet" icon="eye" label={opinion ? "Ask for it again" : "Get a second opinion"} onPress={() => setAsking(true)} />
      )}
      {asking && (
        <StartSheet
          title="Second opinion"
          about={`${ai} checks the change for mistakes, missed cases and files that don't belong. It only reads. Anyone who can see your fork can read the answer in the run's log.`}
          action="Get a second opinion"
          prId={prId}
          instruction={SECOND_OPINION}
          options={{ mode: "ask", follows: run.id, ...(run.issue ? { onIssue: true } : {}) }}
          onClose={() => setAsking(false)}
          onStarted={(started) => {
            setLatest(started);
            setAsking(false);
          }}
        />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
});
