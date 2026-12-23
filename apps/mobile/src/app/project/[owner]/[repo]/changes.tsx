import { Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Pressable, Share, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../../../../auth/AuthProvider";
import { Button } from "../../../../Button";
import { Dock } from "../../../../inbox/DockBar";
import { ApiError } from "../../../../inbox/http";
import { Skeleton } from "../../../../inbox/Skeleton";
import { prSource } from "../../../../inbox/source";
import type { ReleaseNotes } from "../../../../inbox/types";
import { PageScroll, Screen } from "../../../../page";
import { useTheme } from "../../../../theme";
import { Card, Icon, openLink, SectionTitle, text, TextButton } from "../../../../ui";

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** What was merged since a project's latest release, ready to paste into the next one. Only reads. */
export default function ChangesScreen() {
  const theme = useTheme();
  const { signOut } = useAuth();
  const { owner, repo } = useLocalSearchParams<{ owner: string; repo: string }>();
  const [notes, setNotes] = useState<ReleaseNotes | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      prSource.getReleaseNotes({ owner, repo }).then(
        (found) => {
          setNotes(found);
          setError(null);
        },
        (e: unknown) => {
          if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
          setError(e instanceof Error ? e.message : "Something went wrong.");
        },
      ),
    [owner, repo, signOut],
  );
  useEffect(() => void load(), [load]);
  const again = async () => {
    setBusy(true);
    await load();
    setBusy(false);
  };

  const shown = notes?.groups.reduce((sum, g) => sum + g.pulls.length, 0) ?? 0;
  const since = notes && (notes.release ? `since ${notes.release.tag}` : "in the last 30 days");
  return (
    <Screen>
      <Stack.Screen options={{ title: "What's new" }} />
      {!notes && error ? (
        <View style={styles.center}>
          <Text accessibilityRole="alert" style={[text.body, styles.middle, { color: theme.muted }]}>
            {error}
          </Text>
          <Button label="Try again" busy={busy} onPress={() => void again()} />
        </View>
      ) : !notes ? (
        <PageScroll contentContainerStyle={styles.page}>
          <Skeleton label="Looking for what was merged" cards={3} />
        </PageScroll>
      ) : shown === 0 ? (
        <View style={styles.center}>
          <Text style={[text.body, styles.middle, { color: theme.muted }]}>
            Nothing was merged into {repo} {since}.
          </Text>
        </View>
      ) : (
        <PageScroll contentContainerStyle={styles.page}>
          <View style={styles.intro}>
            <Text accessibilityRole="header" style={[text.title, { color: theme.text }]}>
              {notes.total} merged {since}
            </Text>
            <Text style={[text.small, { color: theme.muted }]}>
              {notes.release ? `${repo} ${notes.release.tag} is from ${day(notes.since)}.` : `${repo} has no release yet.`}
              {notes.total > shown && ` Here are ${shown} of them.`}
            </Text>
            {notes.release && <TextButton link icon="link-external" label="See that release on GitHub" onPress={() => openLink(notes.release!.url)} />}
          </View>
          {notes.groups.map((group) => (
            <View key={group.title} style={styles.group}>
              <SectionTitle count={group.pulls.length}>{group.title}</SectionTitle>
              <Card style={styles.card}>
                {group.pulls.map((pull) => (
                  <Pressable
                    key={pull.number}
                    accessibilityRole="link"
                    accessibilityLabel={`${pull.title}, number ${pull.number}, by ${pull.author}`}
                    accessibilityHint="Opens it on GitHub"
                    onPress={() => openLink(pull.url)}
                    style={({ pressed }) => [styles.row, { backgroundColor: pressed ? theme.raised : undefined }]}
                  >
                    <View style={styles.grow}>
                      <Text style={[text.body, { color: theme.text }]}>{pull.title}</Text>
                      <Text style={[text.small, { color: theme.muted }]}>
                        #{pull.number} by {pull.author}
                      </Text>
                    </View>
                    <Icon name="link-external" color={theme.muted} />
                  </Pressable>
                ))}
              </Card>
            </View>
          ))}
          {notes.thanks.length > 0 && <Text style={[text.body, styles.thanks, { color: theme.text }]}>Thanks to {notes.thanks.join(", ")}.</Text>}
          <Text style={[text.small, styles.thanks, { color: theme.muted }]}>The notes are Markdown, so they look right in a release on GitHub. PRPocket posts nothing.</Text>
        </PageScroll>
      )}
      {notes && shown > 0 && (
        <Dock>
          <Button icon="share" label="Copy or share the notes" onPress={() => void Share.share({ message: notes.markdown }).catch(() => undefined)} />
        </Dock>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 18, padding: 24 },
  middle: { textAlign: "center" },
  page: { flexGrow: 1, padding: 14, gap: 10, paddingBottom: 28 },
  intro: { gap: 6, paddingHorizontal: 8, paddingTop: 6 },
  group: { gap: 6 },
  card: { padding: 0, gap: 0, overflow: "hidden" },
  row: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingVertical: 12 },
  grow: { flex: 1, gap: 2 },
  thanks: { paddingHorizontal: 8, paddingTop: 8 },
});
