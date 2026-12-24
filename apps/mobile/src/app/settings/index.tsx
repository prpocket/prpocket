import Constants from "expo-constants";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Alert, AppState, StyleSheet, Text, View } from "react-native";

import { forgetAgent, useAgent } from "../../agent";
import { AgentPicker } from "../../AgentPicker";
import { go } from "../../go";
import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../Button";
import { ApiError } from "../../inbox/http";
import { inDemo } from "../../inbox/demo-mode";
import { LoadNote } from "../../inbox/LoadNote";
import { forgetModel } from "../../inbox/ModelChoice";
import { forget, keep, knownNow } from "../../inbox/remember";
import { forgetReplies } from "../../inbox/SavedReplies";
import { forgetLater } from "../../inbox/useLater";
import { prSource } from "../../inbox/source";
import { forgetMode } from "../../mode";
import { ModeSwitch } from "../../ModeSwitch";
import { INSTALL_URL } from "../../inbox/useInstalled";
import { PageScroll, Screen } from "../../page";
import { PushCard } from "../../push/PushCard";
import { forgetTeamPick } from "../../team/pick";
import { useTheme } from "../../theme";
import { Avatar, Card, Icon, type IconName, openLink, SectionTitle, text, TextButton, markColor } from "../../ui";
import { forgetWelcome } from "../../welcome";

const REPO_URL = "https://github.com/prpocket/prpocket";

const factsOf = (ai: string): [IconName, string][] => [
  ["eye", "Shows your open pull requests, and the ones waiting for your review."],
  ["sparkle-fill", `Asks ${ai} for a fix in your own fork, when you tell it to.`],
  ["shield-check", "Never merges a pull request, and pushes only what you confirm."],
  ["lock", `Your ${ai} key stays in your GitHub. PRPocket never sees it.`],
];

export default function SettingsScreen() {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const { session, signOut } = useAuth();
  const [known] = useState(knownNow);
  const [me, setMe] = useState(known.me);
  const [demo] = useState(inDemo);
  const login = me?.login ?? known.saved.login;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"sign-out" | "delete" | null>(null);

  const load = useCallback(
    () =>
      prSource.me().then(
        (next) => {
          known.sawMe(next);
          keep(known, { login: next.login });
          setMe(next);
          setError(null);
        },
        (e) => setError(e instanceof Error ? e.message : "Something went wrong."),
      ),
    [known],
  );
  useFocusEffect(
    useCallback(() => {
      void load();
      // The app is installed on GitHub, so look again when the user comes back.
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") void load();
      });
      return () => subscription.remove();
    }, [load]),
  );

  const leave = async () => {
    setBusy("sign-out");
    try {
      await signOut();
    } catch {
      Alert.alert("Could not sign out", "Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const confirmSignOut = () =>
    Alert.alert("Sign out?", "You can sign in again with GitHub.", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => void leave() },
    ]);

  const remove = async () => {
    setBusy("delete");
    try {
      await prSource.deleteAccount();
      if (session) await Promise.all([forgetReplies(session.user.id), forgetModel(session.user.id), forgetAgent(session.user.id), forgetMode(session.user.id), forgetLater(session.user.id), forgetTeamPick(session.user.id), forgetWelcome(session.user.id)]);
      forget();
    } catch (e) {
      setBusy(null);
      if (e instanceof ApiError && e.code === "unauthenticated") {
        // An earlier try may have worked without its answer arriving, so don't claim either.
        Alert.alert("Could not confirm the deletion", "Your session has ended. To be sure, sign in again and repeat it.");
        return leave();
      }
      Alert.alert("Could not confirm the deletion", `${e instanceof Error ? e.message : "Something went wrong."} You can safely try again.`);
      return;
    }
    await leave();
  };

  const confirmDelete = () =>
    Alert.alert(
      "Delete your account and data?",
      "PRPocket removes:\n• the GitHub tokens it stored for you\n• your list of pull requests\n• your projects\n• your history with the AI\n• your notification choices\n• the lists, saved replies and your choices of AI, model and mode on this phone\n\nNothing on GitHub changes: your pull requests, branches, forks and the PRPocket workflow stay as they are.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Continue",
          onPress: () =>
            Alert.alert("Delete permanently?", "This can't be undone. You will be signed out.", [
              { text: "Keep my account", style: "cancel" },
              { text: "Delete everything", style: "destructive", onPress: () => void remove() },
            ]),
        },
      ],
    );

  return (
    <Screen>
      <PageScroll contentContainerStyle={styles.content}>
        <SectionTitle>Account</SectionTitle>
        <Card>
          {login && (
            <View accessible accessibilityLabel={demo ? "You are looking at the demo" : `Signed in as ${login}`} style={styles.row}>
              <Avatar login={login} size={40} />
              <View style={styles.grow}>
                <Text style={[text.small, { color: theme.muted }]}>{demo ? "In the demo you are" : "Signed in as"}</Text>
                <Text style={[text.strong, { color: theme.text }]}>{login}</Text>
              </View>
            </View>
          )}
          {!login && !error && <ActivityIndicator color={theme.accent} accessibilityLabel="Loading your account" />}
          <LoadNote problem={error} now={0} onRetry={() => void load()} />
          {demo ? (
            <Button icon="mark-github" label="Leave the demo and sign in" onPress={() => void signOut()} />
          ) : (
            <Button kind="quiet" icon="sign-out" label="Sign out" busy={busy === "sign-out"} disabled={busy === "delete"} onPress={confirmSignOut} />
          )}
        </Card>

        <SectionTitle>What you do here</SectionTitle>
        <ModeSwitch />

        <SectionTitle>Your AI</SectionTitle>
        <AgentPicker />
        <Text style={[text.small, styles.note, { color: theme.muted }]}>It runs in your own forks. Each one needs the key of the AI you choose, and the app shows you how to save it.</Text>

        <SectionTitle>Notifications</SectionTitle>
        <PushCard />

        {!demo && (
          <>
            <SectionTitle>GitHub access</SectionTitle>
            <Card>
              {me && (
                <Text style={[text.body, { color: theme.text }]}>
                  {me.installations.length > 0
                    ? `PRPocket is installed on ${me.installations.join(", ")}.`
                    : "PRPocket isn't installed on any account yet. You need it only for repositories where the AI should work."}
                </Text>
              )}
              <TextButton link icon="link-external" label="Choose accounts and repositories" onPress={() => openLink(INSTALL_URL)} />
            </Card>
          </>
        )}

        <SectionTitle>What PRPocket can and can&apos;t do</SectionTitle>
        <Card>
          {factsOf(ai).map(([icon, fact]) => (
            <View key={fact} style={styles.row}>
              <Icon name={icon} size={18} color={markColor(icon, theme)} />
              <Text style={[text.small, styles.grow, { color: theme.text }]}>{fact}</Text>
            </View>
          ))}
        </Card>

        <SectionTitle>About</SectionTitle>
        <Card>
          <TextButton icon="book" label="How PRPocket works" onPress={() => go("/welcome")} />
          <Text style={[text.small, { color: theme.text }]}>Version {Constants.expoConfig?.version ?? "unknown"}</Text>
          <Text style={[text.small, { color: theme.muted }]}>Free and open source, under the MIT licence.</Text>
          <TextButton link icon="mark-github" label="Source code and ideas" onPress={() => openLink(REPO_URL)} />
        </Card>

        {!demo && (
          <>
            <SectionTitle>Delete</SectionTitle>
            <Card>
              <Text style={[text.small, { color: theme.muted }]}>Removes everything PRPocket stores about you. Nothing on GitHub changes. To take away its access too, uninstall it under GitHub access above.</Text>
              <TextButton
                icon="trash"
                color={theme.danger}
                label={busy === "delete" ? "Deleting…" : "Delete my account and data"}
                disabled={busy !== null}
                onPress={confirmDelete}
              />
            </Card>
          </>
        )}
      </PageScroll>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, gap: 10, paddingBottom: 28 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  grow: { flex: 1 },
  note: { paddingHorizontal: 6 },
});
