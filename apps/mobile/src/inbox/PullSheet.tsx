import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Share, StyleSheet, Text, TextInput } from "react-native";

import { useAgent, useSetup } from "../agent";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { openLink, SectionTitle, text, TextButton } from "../ui";
import { ApiError } from "./http";
import { openAddress, type PullText, writeInstruction, writtenText } from "./pull-text";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import { StartSheet } from "./StartSheet";
import type { IssueView, PullDraft, RunView } from "./types";

interface Props {
  issue: IssueView;
  /** Kept by the screen, so closing this doesn't lose it. Null until there is one. */
  words: PullText | null;
  onWords: (words: PullText) => void;
  onClose: () => void;
  onStarted: (run: RunView) => void;
}

/** Writes the title and description of the pull request, which the user then opens on GitHub. */
export function PullSheet({ issue, words, onWords, onClose, onStarted }: Props) {
  const { name: ai } = useAgent();
  const setup = useSetup(issue.setup);
  const theme = useTheme();
  const { signOut } = useAuth();
  const [draft, setDraft] = useState<PullDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const written = issue.latestQuestion ? writtenText(issue.latestQuestion) : null;

  const load = useCallback(
    () =>
      prSource.getPullDraft(issue.id).then(
        (next) => {
          setDraft(next);
          setError(null);
        },
        (e) => {
          if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
          setError(e instanceof Error ? e.message : "Something went wrong.");
        },
      ),
    [issue.id, signOut],
  );
  useEffect(() => void load(), [load]);

  const now = words ?? draft;
  const useWritten = () => {
    if (written && now) onWords({ title: written.title || now.title, body: written.body });
  };
  const open = () => {
    if (!draft || !now) return;
    const { url, fits } = openAddress(draft.url, now);
    if (fits) return openLink(url);
    Alert.alert("This description is long", "GitHub can't take it along in the link. Copy it first, then paste it there.", [
      { text: "Cancel", style: "cancel" },
      { text: "Copy or share", onPress: () => void Share.share({ message: now.body }).catch(() => undefined) },
      { text: "Open GitHub", onPress: () => openLink(url) },
    ]);
  };

  const field = [styles.field, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }];
  return (
    <Sheet title="Your pull request" close="Close" onClose={onClose}>
      {error && (
        <>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error}
          </Text>
          <Button label="Try again" onPress={() => void load()} />
          {issue.openUrl && <Button kind="quiet" icon="mark-github" label="Write it on GitHub" onPress={() => openLink(issue.openUrl!)} />}
        </>
      )}
      {!draft && !error && <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading the project's template" />}
      {draft && now && (
        <>
          {written && written.body !== now.body && <Button kind="quiet" icon="sparkle-fill" label={`Use ${ai}'s text`} onPress={useWritten} />}
          <SectionTitle>Title</SectionTitle>
          <TextInput accessibilityLabel="Title" multiline scrollEnabled={false} value={now.title} onChangeText={(title) => onWords({ body: now.body, title: title.replace(/\n/g, " ") })} style={field} />
          <SectionTitle>Description</SectionTitle>
          <Text style={[text.small, { color: theme.muted }]}>{draft.template ? "This is the project's template. Fill in what it asks for." : "The project has no template. Say what changes and why."}</Text>
          <TextInput accessibilityLabel="Description" multiline scrollEnabled={false} value={now.body} onChangeText={(body) => onWords({ title: now.title, body })} style={[field, styles.body]} />
          {setup.ready && !setup.outdated && <TextButton icon="sparkle-fill" label={`Let ${ai} write it`} onPress={() => setAsking(true)} />}
          <Button icon="mark-github" label="Continue on GitHub" disabled={!now.title.trim()} onPress={open} />
          <Text style={[text.small, { color: theme.muted }]}>Nothing is posted yet. GitHub shows the text once more, and you open the pull request there.</Text>
          <TextButton icon="share" label="Copy or share the description" onPress={() => void Share.share({ message: now.body }).catch(() => undefined)} />
        </>
      )}
      {asking && draft && (
        <StartSheet
          title={`Let ${ai} write it`}
          about={`${ai} reads your change and fills in the text. It changes no code. In a public fork, anyone can read the answer in the run's log. When it is done, come back here to use it.`}
          action={`Ask ${ai}`}
          prId={issue.id}
          instruction={writeInstruction(draft)}
          options={{ mode: "ask", onIssue: true }}
          pictures={setup}
          onClose={() => setAsking(false)}
          onStarted={onStarted}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  field: { fontSize: 17, lineHeight: 24, textAlignVertical: "top", padding: 14, borderWidth: 1, borderRadius: 22 },
  body: { minHeight: 200, fontSize: 16 },
});
