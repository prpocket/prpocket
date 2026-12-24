import { router, Stack, useLocalSearchParams } from "expo-router";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, StyleSheet, Text, View } from "react-native";

import { chooseAgent, useAgent } from "../../agent";
import { type AgentId, AGENT_LIST, setupFor } from "../../agents";
import { Segmented } from "../../Segmented";
import { Button } from "../../Button";
import { Dock } from "../../inbox/DockBar";
import { prSource } from "../../inbox/source";
import { knownNow } from "../../inbox/remember";
import type { ProjectRef, SetupReport } from "../../inbox/types";
import { INSTALL_URL } from "../../inbox/useInstalled";
import { PageScroll, Screen } from "../../page";
import { MONO, useTheme } from "../../theme";
import { Card, Icon, openLink, text, TextButton } from "../../ui";

const message = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

const sameProject = (a: ProjectRef, b: ProjectRef) => `${a.owner}/${a.repo}`.toLowerCase() === `${b.owner}/${b.repo}`.toLowerCase();

/** Where the key of an AI comes from, and what to know about it. Claude's is explained in its step. */
const KEYS: Record<Exclude<AgentId, "claude">, { title: string; hint: string; label: string; url: string }> = {
  codex: {
    title: "Save your OpenAI key", label: "Create a key at OpenAI", url: "https://platform.openai.com/api-keys",
    hint: "Codex uses a key from OpenAI's developer platform, which needs some credit. A ChatGPT plan doesn't count here.",
  },
  gemini: {
    title: "Save your Gemini key", label: "Create a key in Google AI Studio", url: "https://aistudio.google.com/apikey",
    hint: "The key is free, with a daily limit. Google's terms for unpaid use apply to it, so don't use it for private code.",
  },
};

/** Walks through what a fork needs before the AI can run in it. Secrets are typed on GitHub, never here. */
export default function SetupScreen() {
  const agent = useAgent();
  const { id, issue } = useLocalSearchParams<{ id: string; issue?: string }>();
  const theme = useTheme();
  // The page this was opened from has mostly just read it. It is read again behind that.
  const [pr, setPr] = useState<{ setup: SetupReport; home: ProjectRef; own: boolean } | null>(() => {
    const known = knownNow();
    const pull = issue ? undefined : known.prs.get(id)?.value;
    const seen = issue ? known.issues.get(id)?.value : pull;
    const home = seen?.home ?? pull?.head;
    return seen && home ? { setup: seen.setup, home, own: sameProject(seen, home) } : null;
  });
  const [added, setAdded] = useState<{ url: string; check: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "add" | null>(pr && "check");
  // A double tap can open the question twice, and both can be answered with yes.
  const adding = useRef(false);

  const load = useCallback(
    async () => {
      const known = knownNow();
      const asked = Date.now();
      // Kept, so that the page this was opened from doesn't ask for a setup that is done.
      const read = issue
        ? prSource.getIssue(id).then((it) => {
            known.issues.set(id, it, asked);
            return it;
          })
        : prSource.get(id).then((it) => {
            known.sawPull(it, asked);
            return { owner: it.owner, repo: it.repo, setup: it.setup, home: it.home ?? it.head };
          });
      return read.then(
        ({ owner, repo, setup, home }) => {
          if (home) setPr({ setup, home, own: sameProject({ owner, repo }, home) });
          setError(home ? null : "You have no fork of this project yet. Create it on GitHub first.");
        },
        (e) => setError(message(e)),
      );
    },
    // The server's answer can depend on the agent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id, issue, agent.id],
  );
  useEffect(() => {
    void load().finally(() => setBusy((now) => (now === "check" ? null : now)));
    // Every step happens on GitHub, so look again when the user comes back.
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void load();
    });
    return () => subscription.remove();
  }, [load]);

  if (!pr) {
    return (
      <Screen>
        <View style={styles.center}>
          {error ? (
            <>
              <Text accessibilityRole="alert" style={[text.body, { color: theme.danger }]}>
                {error}
              </Text>
              <Button
                icon="sync"
                label="Try again"
                onPress={() => {
                  setError(null);
                  void load();
                }}
              />
            </>
          ) : (
            <ActivityIndicator accessibilityLabel="Loading" size="large" color={theme.accent} />
          )}
        </View>
      </Screen>
    );
  }

  const { home, own } = pr;
  const setup = setupFor(pr.setup, agent.id);
  const { name: ai } = agent;
  const key = agent.id === "claude" ? null : KEYS[agent.id];
  const repo = `${home.owner}/${home.repo}`;
  const github = `https://github.com/${repo}`;
  const status = (name: string) => setup.checks.find((c) => c.id === name)?.status;
  const access = status("app-access") !== "missing";
  const outdated = setup.outdated === true && status("workflow-file") === "ok";
  const workflow = status("workflow-file") === "ok" && status("workflow-version") === "ok" && !outdated;

  const add = () =>
    Alert.alert("Open a setup pull request?", `PRPocket ${outdated ? "replaces its" : "adds one"} workflow file in ${repo}. You review and merge it on GitHub.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Open it",
        onPress: async () => {
          if (adding.current) return;
          adding.current = true;
          setBusy("add");
          setError(null);
          try {
            setAdded(await prSource.openSetup(id, Boolean(issue)));
          } catch (e) {
            setError(message(e));
          } finally {
            setBusy(null);
            adding.current = false;
          }
        },
      },
    ]);

  return (
    <Screen>
      <Stack.Screen options={{ title: `Set up ${ai}` }} />
      <PageScroll contentContainerStyle={styles.content}>
        <Text style={[text.title, { color: theme.text }]}>{!setup.ready ? "One-time setup" : outdated ? "An update is ready" : "Ready to go"}</Text>
        <Text style={[text.body, { color: theme.muted }]}>
          {ai} runs in <Text style={{ color: theme.text, fontWeight: "600" }}>{repo}</Text>, on your account.{own ? "" : " The original project needs nothing."}
        </Text>
        <Segmented role="radio" label="Which AI runs here" options={AGENT_LIST.map((a) => ({ key: a.id, label: a.name, hint: a.needs }))} value={agent.id} onChange={chooseAgent} />
        {error && (
          <Text accessibilityRole="alert" selectable style={[text.body, { color: theme.danger }]}>
            {error}
          </Text>
        )}

        <Step number={1} title="Give PRPocket access" done={access} hint="Choose only the repositories you want.">
          <TextButton link icon="link-external" label="Choose repositories" onPress={() => openLink(INSTALL_URL)} />
        </Step>
        <Step
          number={2}
          title={outdated ? "Update the workflow" : "Add the workflow"}
          done={workflow}
          hint={
            added
              ? added.check
                ? `It runs "${added.check}" to check each change. Review and merge the pull request.`
                : "No test command was found, so changes are made without a test. Review and merge the pull request."
              : outdated
                ? "The new version can run Claude, Codex and Gemini, alone or as a team, and Claude no longer needs its own GitHub app. If you edited the file, check your changes in the pull request."
                : `PRPocket opens a pull request in ${own ? "this repository" : "your fork"}, fitted to the project.`
          }
        >
          {added ? (
            <TextButton link icon="git-pull-request" label="Review and merge on GitHub" onPress={() => openLink(added.url)} />
          ) : (
            <TextButton icon="git-pull-request" label={busy === "add" ? "Opening…" : "Open the setup pull request"} disabled={!access || busy !== null} onPress={add} />
          )}
        </Step>
        <Step number={3} title="Turn on Actions" done={status("actions") === "ok"} hint={own ? "Your AI runs in GitHub Actions. This says Done once the workflow is merged and Actions is on." : "Forks have GitHub Actions off until you enable them."}>
          <TextButton link icon="link-external" label="Open the Actions tab" onPress={() => openLink(`${github}/actions`)} />
        </Step>
        {key && (
          <Step number={4} title={key.title} done={status("secret") === "ok"} hint={key.hint}>
            <TextButton link icon="key" label={key.label} onPress={() => openLink(key.url)} />
            <Text style={[text.small, { color: theme.muted }]}>Save it on GitHub as a secret with this name. PRPocket never sees it.</Text>
            <Text selectable style={[styles.code, { color: theme.text, backgroundColor: theme.raised }]}>
              {agent.secret}
            </Text>
            <TextButton link icon="link-external" label="Add the secret" onPress={() => openLink(`${github}/settings/secrets/actions/new`)} />
          </Step>
        )}
        {!key && (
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
        )}

        <TextButton link icon="link-external" label="Runs won't start? Check the Actions tab" onPress={() => openLink(`${github}/actions`)} />

        {!own && (
          <View style={[styles.tip, { backgroundColor: theme.accentSoft }]}>
            <Icon name="light-bulb" size={18} color={theme.accent} />
            <Text style={[text.small, styles.grow, { color: theme.text }]}>
              From now on, start new branches from the original project, not from your fork&apos;s default branch. Otherwise the workflow file will show up in
              your pull requests.
            </Text>
          </View>
        )}
      </PageScroll>
      <Dock>
        {setup.ready && !outdated ? (
          <Button icon="check" label="Done" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
        ) : (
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
        )}
      </Dock>
    </Screen>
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
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  content: { padding: 16, gap: 12, paddingBottom: 28 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  grow: { flex: 1 },
  number: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: "center", justifyContent: "center" },
  body: { gap: 10, paddingLeft: 36 },
  code: { fontFamily: MONO, fontSize: 14, borderRadius: 12, overflow: "hidden", paddingHorizontal: 10, paddingVertical: 8 },
  tip: { flexDirection: "row", gap: 12, borderRadius: 22, padding: 14 },
});
