import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { AgentScope } from "../../agent";
import { Button } from "../../Button";
import { DiffFile } from "../../inbox/Diff";
import { Dock } from "../../inbox/DockBar";
import { ReportCard } from "../../inbox/ReportCard";
import { prSource } from "../../inbox/source";
import { canCompare, facts, inOrder, namesOf, onlyIn, rivals, sameChange, type Try } from "../../inbox/tries";
import { showHidden } from "../../inbox/visible";
import { PageScroll, Screen } from "../../page";
import { Segmented } from "../../Segmented";
import { useTheme } from "../../theme";
import { Card, openLink, SectionTitle, text, TextButton } from "../../ui";

const KEYS = ["0", "1"] as const;

async function readBoth(id: string): Promise<[Try, Try] | null> {
  const run = await prSource.getRun(id);
  if (!canCompare(run)) return null;
  const pair = inOrder(run, await prSource.getRun(run.other!.id));
  const [first, second] = await Promise.all(pair.map((one) => prSource.getDiff(one.id)));
  return [{ run: pair[0], diff: first }, { run: pair[1], diff: second }];
}

/** The name over a column. `own`: in the colour of the AI whose try it is. */
function TryName({ title, on, own }: { title: string; on: boolean; own: boolean }) {
  const theme = useTheme();
  return (
    <View style={[styles.value, styles.name]}>
      {own && <View style={[styles.dot, { backgroundColor: theme.agentMark }]} />}
      <Text style={[text.small, styles.bold, styles.shrink, { color: own ? theme.agent : on ? theme.accent : theme.text }]}>{title}</Text>
    </View>
  );
}

/** Two finished tries at the same task: what differs, each change, and choosing one. */
export default function CompareScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const [tries, setTries] = useState<[Try, Try] | null>(null);
  const [shown, setShown] = useState<(typeof KEYS)[number]>("0");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      readBoth(id).then(
        (both) => {
          // One of them was pushed or discarded meanwhile.
          if (!both) return router.replace({ pathname: "/run/[id]", params: { id } });
          setTries(both);
          setError(null);
        },
        (e) => setError(e instanceof Error ? e.message : "Something went wrong."),
      ),
    [id],
  );
  useEffect(() => void load(), [load]);

  const picked = tries?.[Number(shown)];
  // The page before may be about either of them, so it makes way for the chosen one.
  const keep = async () => {
    if (!picked) return;
    setBusy(true);
    try {
      if (picked.run.state === "aside") await prSource.keepRun(picked.run.id);
      router.dismissTo({ pathname: "/run/[id]", params: { id: picked.run.id } });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  };

  const only = tries && onlyIn(...tries);
  const names = tries ? namesOf(tries[0].run, tries[1].run) : [];
  const two = tries !== null && rivals(tries[0].run, tries[1].run) !== null;
  return (
    <Screen>
      <PageScroll contentContainerStyle={styles.content}>
        {error && (
          <Card>
            <Text accessibilityRole="alert" style={[text.body, { color: theme.danger }]}>
              {error}
            </Text>
            <TextButton label="Try again" icon="sync" onPress={() => void load()} />
          </Card>
        )}
        {!tries && !error && <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading both tries" />}
        {tries && picked && (
          <>
            <Card>
              <View style={styles.row}>
                <View style={styles.label} />
                {names.map(({ title }, i) => (
                  <AgentScope key={title} agent={tries[i].run.agent}>
                    <TryName title={title} on={String(i) === shown} own={two} />
                  </AgentScope>
                ))}
              </View>
              {facts(...tries).map(({ label, values, same }) => (
                <View
                  key={label}
                  accessible
                  accessibilityLabel={`${label}. ${names[0].title}: ${values[0]}. ${names[1].title}: ${values[1]}.`}
                  style={[styles.row, styles.fact, { borderTopColor: theme.border }]}
                >
                  <Text style={[text.small, styles.label, { color: theme.muted }]}>{label}</Text>
                  {values.map((value, i) => (
                    <Text key={i} style={[text.small, styles.value, !same && styles.bold, { color: same ? theme.muted : theme.text }]}>
                      {value}
                    </Text>
                  ))}
                </View>
              ))}
              {sameChange(...tries) && <Text style={[text.small, { color: theme.text }]}>Both make exactly the same change.</Text>}
              {only &&
                ([only.first, only.second] as const).map(
                  (paths, i) =>
                    paths.length > 0 && (
                      <Text key={i} style={[text.small, { color: theme.text }]}>
                        <Text style={styles.bold}>Only {names[i].said} changes: </Text>
                        {paths.slice(0, 5).map(showHidden).join(", ")}
                        {paths.length > 5 ? ` and ${paths.length - 5} more` : ""}
                      </Text>
                    ),
                )}
            </Card>
            <Segmented options={KEYS.map((key, i) => ({ key, label: names[i].title }))} value={shown} onChange={setShown} label="Which try to read" />
            {picked.run.report && (
              <AgentScope agent={picked.run.agent}>
                <ReportCard report={picked.run.report} />
              </AgentScope>
            )}
            <SectionTitle count={picked.diff.files.length}>Changes</SectionTitle>
            {picked.diff.truncated && <TextButton link label="Not everything fits here. See it on GitHub" icon="link-external" onPress={() => openLink(picked.diff.compareUrl)} />}
            {picked.diff.files.map((file) => (
              <DiffFile key={`${shown} ${file.path}`} file={file} wrap />
            ))}
            <Text style={[text.small, styles.end, { color: theme.muted }]}>The other one is kept until you push, so you can still change your mind.</Text>
          </>
        )}
      </PageScroll>
      {picked && (
        <Dock row>
          <Button icon="check" label={`Use ${names[Number(shown)].said}`} fill busy={busy} onPress={() => void keep()} />
        </Dock>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, gap: 12, paddingBottom: 28 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  fact: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 10 },
  label: { flex: 1.1 },
  value: { flex: 1 },
  bold: { fontWeight: "700" },
  name: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  shrink: { flexShrink: 1 },
  end: { textAlign: "center", paddingHorizontal: 12 },
});
