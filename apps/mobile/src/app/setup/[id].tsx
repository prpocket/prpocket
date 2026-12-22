import { Stack, useLocalSearchParams } from "expo-router";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, AppState, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "../../Button";
import { prSource } from "../../inbox/source";
import type { ProjectRef, SetupReport } from "../../inbox/types";
import { MONO, useTheme } from "../../theme";
import { Card, Icon, openLink, text, TextButton } from "../../ui";

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** Walks through what a fork needs before Claude can run in it. Secrets are typed on GitHub, never here. */
export default function SetupScreen() {
  const { id, issue } = useLocalSearchParams<{ id: string; issue?: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const [pr, setPr] = useState<{ setup: SetupReport; home: ProjectRef } | null>(null);
  const [added, setAdded] = useState<{ url: string; check: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "add" | null>(null);

  const load = useCallback(
    () =>
      (issue ? prSource.getIssue(id) : prSource.get(id).then((pr) => ({ setup: pr.setup, home: pr.home ?? pr.head }))).then(
        ({ setup, home }) => {
          // Without a fork there is nothing to set up, and nothing links here.
          if (home) setPr({ setup, home });
          setError(null);
        },
        (e) => setError(message(e)),
      ),
    [id, issue],
  );
  useEffect(() => {
    void load();
    // Every step happens on GitHub, so look again when the user comes back.
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void load();
    });
    return () => subscription.remove();
  }, [load]);

  if (!pr) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        {error ? <Text style={[text.body, { color: theme.danger }]}>{error}</Text> : <ActivityIndicator size="large" color={theme.accent} />}
      </View>
    );
  }

  const { home } = pr;
  const repo = `${home.owner}/${home.repo}`;
  const github = `https://github.com/${repo}`;
  const status = (name: string) => pr.setup.checks.find((c) => c.id === name)?.status;
  const access = status("app-access") !== "missing";
  const outdated = pr.setup.outdated === true && status("workflow-file") === "ok";
  const workflow = status("workflow-file") === "ok" && status("workflow-version") === "ok" && !outdated;

  const add = () =>
    Alert.alert("Open a setup pull request?", `PRPocket ${outdated ? "replaces its" : "adds one"} workflow file in ${repo}. You review and merge it on GitHub.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Open it",
        onPress: async () => {
          setBusy("add");
          setError(null);
          try {
            setAdded(await prSource.openSetup(id, Boolean(issue)));
          } catch (e) {
            setError(message(e));
          } finally {
            setBusy(null);
          }
        },
      },
    ]);

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: "Set up Claude" }} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[text.title, { color: theme.text }]}>{pr.setup.ready ? "Ready to go" : "One-time setup"}</Text>
        <Text style={[text.body, { color: theme.muted }]}>
          Claude runs in <Text style={{ color: theme.text, fontWeight: "600" }}>{repo}</Text>, on your account. The original project needs nothing.
        </Text>
        {error && (
          <Text accessibilityRole="alert" selectable style={[text.body, { color: theme.danger }]}>
            {error}
          </Text>
        )}

        <Step number={1} title="Give PRPocket access" done={access} hint="Choose only the repositories you want.">
          <TextButton link icon="link-external" label="Choose repositories" onPress={() => openLink("https://github.com/apps/prpocket/installations/new")} />
        </Step>
        <Step
          number={2}
          title={outdated ? "Update the workflow" : "Add the workflow"}
          done={workflow}
          hint={
            added
              ? added.check
                ? `Claude will run "${added.check}" before each commit. Review and merge the pull request.`
                : "No test command was found, so Claude commits without one. Review and merge the pull request."
              : outdated
                ? "The new version tries again when GitHub has a brief problem. If you edited the file, check your changes in the pull request."
                : "PRPocket opens a pull request in your fork, fitted to this project."
          }
        >
          {added ? (
            <TextButton link icon="git-pull-request" label="Review and merge on GitHub" onPress={() => openLink(added.url)} />
          ) : (
            <TextButton icon="git-pull-request" label={busy === "add" ? "Opening…" : "Open the setup pull request"} disabled={!access || busy !== null} onPress={add} />
          )}
        </Step>
        <Step number={3} title="Turn on Actions" done={status("actions") === "ok"} hint="Forks have GitHub Actions off until you enable them.">
          <TextButton link icon="link-external" label="Open the Actions tab" onPress={() => openLink(`${github}/actions`)} />
        </Step>
        <Step number={4} title="Save your Claude token" done={status("secret") === "ok"} hint="On your computer, run this and copy the token it prints:">
          <Text selectable style={[styles.code, { color: theme.text, backgroundColor: theme.raised }]}>
            claude setup-token
          </Text>
          <Text style={[text.small, { color: theme.muted }]}>
            No &quot;claude&quot; command? With Node installed, run this instead: npx @anthropic-ai/claude-code setup-token
          </Text>
          <Text style={[text.small, { color: theme.muted }]}>Save it on GitHub as a secret with this name. PRPocket never sees it.</Text>
          <Text selectable style={[styles.code, { color: theme.text, backgroundColor: theme.raised }]}>
            CLAUDE_CODE_OAUTH_TOKEN
          </Text>
          <TextButton link icon="link-external" label="Add the secret" onPress={() => openLink(`${github}/settings/secrets/actions/new`)} />
        </Step>
        <Step number={5} title="Install the Claude app" done={null} hint="It lets Claude push its work. PRPocket can't check this one.">
          <TextButton link icon="link-external" label="Open the Claude app" onPress={() => openLink("https://github.com/apps/claude")} />
        </Step>

        <TextButton link icon="link-external" label="Runs won't start? Check the Actions tab" onPress={() => openLink(`${github}/actions`)} />

        <View style={[styles.tip, { backgroundColor: theme.accentSoft }]}>
          <Icon name="light-bulb" size={18} color={theme.accent} />
          <Text style={[text.small, styles.grow, { color: theme.text }]}>
            From now on, start new branches from the original project, not from your fork&apos;s default branch. Otherwise the workflow file will show up in
            your pull requests.
          </Text>
        </View>
      </ScrollView>
      <View style={[styles.dock, { borderColor: theme.border, paddingBottom: Math.max(insets.bottom, 12) }]}>
        <Button
          icon="sync"
          label="Check again"
          busy={busy === "check"}
          onPress={async () => {
            setBusy("check");
            await load();
            setBusy(null);
          }}
        />
      </View>
    </View>
  );
}

function Step(props: { number: number; title: string; hint: string; done: boolean | null; children: ReactNode }) {
  const theme = useTheme();
  return (
    <Card>
      <View style={styles.row}>
        {props.done ? (
          <Icon name="check-circle-fill" size={24} color={theme.success} />
        ) : (
          <View style={[styles.number, { borderColor: theme.accent }]}>
            <Text style={[text.small, { color: theme.accent, fontWeight: "700" }]}>{props.number}</Text>
          </View>
        )}
        <Text accessibilityLabel={`Step ${props.number}, ${props.title}${props.done ? ", done" : ""}`} style={[text.strong, styles.grow, { color: theme.text }]}>
          {props.title}
        </Text>
        {props.done && <Text style={[text.small, { color: theme.success, fontWeight: "600" }]}>Done</Text>}
      </View>
      {!props.done && (
        <View style={styles.body}>
          <Text style={[text.small, { color: theme.muted }]}>{props.hint}</Text>
          {props.children}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  content: { padding: 16, gap: 12, paddingBottom: 28 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  grow: { flex: 1 },
  number: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  body: { gap: 10, paddingLeft: 36 },
  code: { fontFamily: MONO, fontSize: 14, borderRadius: 8, overflow: "hidden", paddingHorizontal: 10, paddingVertical: 8 },
  tip: { flexDirection: "row", gap: 12, borderRadius: 16, padding: 14 },
  dock: { paddingHorizontal: 14, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
});
