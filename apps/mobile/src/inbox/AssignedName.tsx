import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { Icon, text, TextButton } from "../ui";
import { findPeople, type JiraNames } from "./assigned";
import { SearchBox } from "./SearchBox";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import type { ProjectRef } from "./types";

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** The user says who they are in a project's Jira, because PRPocket reads it without signing in. */
export function AssignedName({ project: { owner, repo }, onClose, onChanged }: { project: ProjectRef; onClose: () => void; onChanged: () => void }) {
  const theme = useTheme();
  const [names, setNames] = useState<JiraNames | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stopped = false;
    prSource.listJiraPeople({ owner, repo }).then(
      (found) => !stopped && setNames(found),
      (e: unknown) => !stopped && setProblem(messageOf(e)),
    );
    return () => {
      stopped = true;
    };
  }, [owner, repo, turn]);

  const choose = async (person: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await prSource.setJiraPerson({ owner, repo }, person);
      onChanged();
    } catch (e) {
      setError(messageOf(e));
      setBusy(false);
    }
  };
  const typed = query.trim();
  const found = names ? findPeople(names.people, query) : [];

  return (
    <Sheet title="Who are you in Jira?" onClose={() => !busy && onClose()}>
      <Text style={[text.body, { color: theme.text }]}>
        PRPocket reads {names?.host ?? "this Jira"} without signing in, so it can&apos;t know which name is yours. Choose it, and the tickets assigned to you show up with your issues.
      </Text>
      {error && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error}
        </Text>
      )}
      <SearchBox
        value={query}
        onChange={(next) => {
          setQuery(next);
          setError(null);
        }}
        placeholder="Your name there"
      />
      {found.length > 0 && (
        <View style={[styles.box, { backgroundColor: theme.card, borderColor: theme.border }]}>
          {found.map(({ id, name }, i) => {
            const on = names?.name === name;
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityState={{ selected: on, disabled: busy }}
                accessibilityHint="Says that this is you"
                disabled={busy}
                onPress={() => void choose(id)}
                style={({ pressed }) => [styles.person, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border }, { backgroundColor: pressed ? theme.raised : undefined, opacity: busy ? 0.5 : 1 }]}
              >
                <Text numberOfLines={1} style={[text.body, styles.grow, { color: theme.text }]}>
                  {name}
                </Text>
                {on && <Icon name="check" size={18} color={theme.accent} />}
              </Pressable>
            );
          })}
        </View>
      )}
      {!names && !problem && <ActivityIndicator color={theme.accent} accessibilityLabel="Loading the names" style={styles.wait} />}
      {problem && !names && (
        <View>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {problem} You can still type your name.
          </Text>
          <TextButton
            icon="sync"
            label="Load the names again"
            onPress={() => {
              setProblem(null);
              setTurn(turn + 1);
            }}
          />
        </View>
      )}
      {typed !== "" && found.length === 0 && <Button label={`I am ${typed}`} busy={busy} onPress={() => void choose(typed)} />}
      <Text style={[text.small, { color: theme.muted }]}>The list has those with the newest tickets. If you aren&apos;t in it, type your whole name as Jira shows it. PRPocket keeps it to look for your tickets, and never writes in Jira.</Text>
      <TextButton icon="x-circle" label="I have no name there" disabled={busy} onPress={() => void choose(null)} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, overflow: "hidden" },
  person: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48, paddingHorizontal: 16, paddingVertical: 10 },
  grow: { flex: 1 },
  wait: { paddingVertical: 24 },
});
