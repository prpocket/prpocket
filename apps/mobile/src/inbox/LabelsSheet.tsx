import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { Icon, openLink, text } from "../ui";
import { findLabels, labelChange, labelColor } from "./labels";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import type { Label, LabelChoice, ProjectRef } from "./types";

interface Props {
  item: ProjectRef & { number: number; url: string };
  onClose: () => void;
  onSaved: (labels: Label[]) => void;
}

/** With fewer, a search box is only in the way. */
const SEARCH_FROM = 10;

/** Sets the labels of an issue or a pull request. */
export function LabelsSheet({ item, onClose, onSaved }: Props) {
  const theme = useTheme();
  const { owner, repo, number, url } = item;
  const [choice, setChoice] = useState<LabelChoice | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    () =>
      prSource.getLabels({ owner, repo }, number).then(
        (next) => {
          setChoice(next);
          setPicked(new Set(next.on));
          setError(null);
        },
        (e) => setError(e instanceof Error ? e.message : "Something went wrong."),
      ),
    [owner, repo, number],
  );
  useEffect(() => void load(), [load]);

  const change = labelChange(choice?.on ?? [], picked);
  const same = change.add.length + change.remove.length === 0;
  const toggle = (name: string) => {
    const next = new Set(picked);
    if (!next.delete(name)) next.add(name);
    setPicked(next);
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      onSaved((await prSource.changeLabels({ owner, repo }, number, change)).labels);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  };

  return (
    <Sheet title="Labels" onClose={() => !busy && onClose()}>
      {error && (
        <>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error}
          </Text>
          {choice ? <Button kind="quiet" icon="mark-github" label="Open on GitHub" onPress={() => openLink(url)} /> : <Button label="Try again" onPress={() => void load()} />}
        </>
      )}
      {!choice && !error && <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading the labels" />}
      {choice && !choice.canTriage && <Text style={[text.body, { color: theme.muted }]}>Only the project&apos;s team can change labels.</Text>}
      {choice?.canTriage && (
        <>
          <Button label="Save labels" busy={busy} disabled={same} onPress={() => void save()} />
          {choice.all.length >= SEARCH_FROM && (
            <TextInput
              accessibilityLabel="Search labels"
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Search"
              placeholderTextColor={theme.muted}
              value={query}
              onChangeText={setQuery}
              style={[styles.search, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]}
            />
          )}
          {choice.all.length === 0 && <Text style={[text.body, { color: theme.muted }]}>This project has no labels yet.</Text>}
          {findLabels(choice.all, choice.on, query).map((label) => {
            const on = picked.has(label.name);
            return (
              <Pressable
                key={label.name}
                accessibilityRole="checkbox"
                accessibilityLabel={label.name}
                accessibilityHint={label.description}
                accessibilityState={{ checked: on, disabled: busy }}
                disabled={busy}
                onPress={() => toggle(label.name)}
                style={[styles.label, { backgroundColor: theme.card, borderColor: on ? theme.accent : theme.border }]}
              >
                <View style={[styles.dot, { backgroundColor: labelColor(label.color, theme.muted), borderColor: theme.border }]} />
                <View style={styles.grow}>
                  <Text style={[text.strong, { color: theme.text }]}>{label.name}</Text>
                  {label.description && (
                    <Text numberOfLines={2} style={[text.small, { color: theme.muted }]}>
                      {label.description}
                    </Text>
                  )}
                </View>
                {on && <Icon name="check" size={20} color={theme.accent} />}
              </Pressable>
            );
          })}
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  search: { minHeight: 48, fontSize: 17, borderWidth: 1, borderRadius: 24, paddingHorizontal: 14 },
  label: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 8 },
  dot: { width: 14, height: 14, borderRadius: 7, borderWidth: 1 },
});
