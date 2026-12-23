import { useState } from "react";
import { StyleSheet, Text, TextInput } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { text, TextButton } from "../ui";
import { AssignedName } from "./AssignedName";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import type { ProjectRef } from "./types";

/** Says which public Jira a project uses, or that it uses none. */
export function JiraSheet({ project, connected, onClose, onChanged }: { project: ProjectRef; connected: boolean; onClose: () => void; onChanged: () => void }) {
  const theme = useTheme();
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  };
  const connect = () => void act(() => prSource.connectJira(project, url.trim()));

  if (naming) return <AssignedName project={project} onClose={onClose} onChanged={onChanged} />;
  return (
    <Sheet title="Tickets in Jira" onClose={() => !busy && onClose()}>
      <Text style={[text.body, { color: theme.text }]}>
        Some projects keep their tickets in a public Jira. Paste a link to any ticket of {project.repo}, and you see them here.
      </Text>
      {error && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error}
        </Text>
      )}
      <TextInput
        accessibilityLabel="Link to a Jira ticket"
        autoFocus
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="done"
        editable={!busy}
        placeholder="https://name.atlassian.net/browse/ABC-12"
        placeholderTextColor={theme.muted}
        value={url}
        onChangeText={setUrl}
        onSubmitEditing={() => url.trim() && connect()}
        style={[styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.accent }]}
      />
      <Button label="Show these tickets" busy={busy} disabled={!url.trim()} onPress={connect} />
      <Text style={[text.small, { color: theme.muted }]}>PRPocket reads Jira without signing in and never writes there.</Text>
      {connected && <TextButton icon="person" label="Say which name there is yours" disabled={busy} onPress={() => setNaming(true)} />}
      {connected && <TextButton icon="x-circle" color={theme.danger} label="This project has no Jira" disabled={busy} onPress={() => void act(() => prSource.disconnectJira(project))} />}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 50, borderWidth: 1.5, borderRadius: 25, paddingHorizontal: 14, paddingVertical: 0, fontSize: 16 },
});
