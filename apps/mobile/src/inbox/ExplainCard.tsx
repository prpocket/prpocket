import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useAgent } from "../agent";
import { go } from "../go";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { Card, Icon, openLink, text, TextButton } from "../ui";
import { EXPLAIN, isActive, plainText, runLabel } from "./logic";
import { StartSheet } from "./StartSheet";
import type { PrDetail, RunView } from "./types";

interface Props {
  pr: PrDetail;
  /** The last thing asked about this PR. */
  question: RunView | null;
  onStarted: (run: RunView) => void;
  onAsk: () => void;
}

/** For someone else's pull request: Claude explains it before the user reviews it. */
export function ExplainCard({ pr, question, onStarted, onAsk }: Props) {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const [starting, setStarting] = useState(false);

  const { home, setup } = pr;
  const asked = question && question.state !== "discarded" ? question : null;
  const older = asked?.readSha !== undefined && asked.readSha !== pr.headSha;

  const openSetup = () => go({ pathname: "/setup/[id]", params: { id: pr.id } });

  return (
    <Card>
      <View style={styles.row}>
        <Icon name="sparkle-fill" size={18} color={theme.agentMark} />
        <Text accessibilityRole="header" style={[text.strong, styles.grow, { color: theme.text }]}>
          Before you review
        </Text>
      </View>
      {asked && (
        <Pressable
          accessibilityRole="button"
          onPress={() => go({ pathname: "/run/[id]", params: { id: asked.id, branch: pr.head.branch } })}
          style={[styles.answer, { backgroundColor: theme.raised }]}
        >
          <View style={styles.row}>
            <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.text, fontWeight: "600" }]}>
              {asked.instruction.split("\n")[0]}
            </Text>
            <Icon name="chevron-right" color={theme.muted} />
          </View>
          <Text numberOfLines={4} style={[text.small, { color: theme.muted }]}>
            {asked.answer ? plainText(asked.answer) : runLabel(asked)}
          </Text>
          {asked.answer && older && <Text style={[text.small, { color: theme.warning, fontWeight: "600" }]}>There are newer commits since this answer.</Text>}
        </Pressable>
      )}
      {!asked && (
        <Text style={[text.small, { color: theme.muted }]}>
          {ai} tells you what this change does, where to look first and what could go wrong. It only reads, and the decision stays yours.
        </Text>
      )}
      {!home ? (
        <>
          <Text style={[text.small, { color: theme.text }]}>
            {ai} reads in your own copy of the project, and you don&apos;t have one yet. Fork it, then pull down here to refresh.
          </Text>
          <TextButton link icon="repo-forked" label={`Fork ${pr.owner}/${pr.repo}`} onPress={() => openLink(`https://github.com/${pr.owner}/${pr.repo}/fork`)} />
        </>
      ) : !setup.ready || setup.outdated ? (
        <Button agent kind="quiet" icon="tools" label={setup.ready ? "Update the workflow" : `Set up ${ai}`} onPress={openSetup} />
      ) : asked && isActive(asked.state) ? null : (
        <View style={styles.row}>
          {(!asked || older || asked.state === "failed") && <Button icon="sparkle-fill" label={asked ? "Again" : "Explain"} fill onPress={() => setStarting(true)} />}
          <Button kind="quiet" icon="comment-discussion" label="Ask" fill onPress={onAsk} />
        </View>
      )}
      {starting && (
        <StartSheet
          title="Explain"
          about={`${ai} reads this pull request in ${home?.owner}/${home?.repo}, on your account. Anyone who can see that repository can read the answer in the run's log.`}
          action="Explain this pull request"
          prId={pr.id}
          instruction={EXPLAIN}
          options={{ mode: "ask" }}
          onClose={() => setStarting(false)}
          onStarted={(run) => {
            setStarting(false);
            onStarted(run);
          }}
        />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
  answer: { borderRadius: 18, padding: 12, gap: 6 },
});
