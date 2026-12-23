import { StyleSheet, Text, View } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { text } from "../ui";
import { ModelChoice, useModel } from "./ModelChoice";
import { withModel } from "./models";
import { AddReferences, ReferenceNote, ReferenceStrip } from "./ReferenceStrip";
import { Sheet } from "./Sheet";
import type { RunView, SetupReport, StartOptions } from "./types";
import { useReferences } from "./useReferences";
import { useSend } from "./useSend";

interface Props {
  title: string;
  /** What Claude does, where, and who can read the answer. */
  about: string;
  action: string;
  prId: string;
  instruction: string;
  options: StartOptions;
  /** Given where pictures can go along: the report of the repository it runs in. */
  pictures?: SetupReport;
  onClose: () => void;
  onStarted: (run: RunView) => void;
}

/** Before a ready-made question is sent: what happens, and with which model. */
export function StartSheet({ title, about, action, prId, instruction, options, pictures, onClose, onStarted }: Props) {
  const theme = useTheme();
  const [model, setModel] = useModel();
  const { busy, error, send } = useSend();
  const references = useReferences({ setup: pictures, workId: prId, onIssue: options.onIssue });

  const start = async () => {
    const run = await send(prId, instruction, { ...options, ...withModel(model) }, references.items);
    if (run) onStarted(run);
  };

  return (
    <Sheet title={title} onClose={() => !busy && onClose()}>
      {error && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error}
        </Text>
      )}
      <Text style={[text.body, { color: theme.text }]}>{about}</Text>
      <ModelChoice model={model} onModel={setModel} disabled={busy} />
      {pictures && (
        <View style={styles.pictures}>
          <AddReferences references={references} busy={busy} />
          <Text style={[text.small, styles.grow, { color: theme.muted }]}>Add pictures if they help.</Text>
        </View>
      )}
      <ReferenceStrip references={references} busy={busy} />
      <ReferenceNote references={references} />
      <Button icon="sparkle-fill" label={action} busy={busy} disabled={!references.ready} onPress={() => void start()} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  pictures: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
});
