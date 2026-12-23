import { type ReactNode, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Icon, text, TextButton } from "../ui";
import { type AssignedItem, byAge, factsOf, nameOf, progressOf } from "./assigned";
import { labelColor } from "./labels";
import type { AssignedLook } from "./useAssigned";

const FIRST = 3;
const MAX_LABELS = 3;

interface Props {
  assigned: AssignedLook;
  /** The one that is being opened. */
  opening: AssignedItem | null;
  disabled?: boolean;
  hint: string;
  onPress: (item: AssignedItem) => void;
}

/** What is assigned to the user, the newest first, the rest and what is old on request, and which sources could not be read. */
export function AssignedRows({ assigned, opening, disabled = false, hint, onPress }: Props) {
  const theme = useTheme();
  const [all, setAll] = useState(false);
  const { found, error, loading, now, load } = assigned;
  const { recent, older } = byAge(found?.items ?? [], now);
  const shown = all ? [...recent, ...older] : recent.slice(0, FIRST);
  const hidden = recent.length + older.length - shown.length;
  const problems = error ? [error] : (found?.problems ?? []).map(({ source, message }) => (message.includes(source) ? message : `${source}: ${message}`));
  return (
    <>
      {shown.map((item, i) => (
        <View key={`${item.owner}/${nameOf(item)}`} style={i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border }}>
          <Row item={item} old={older.includes(item)} now={now} busy={item === opening} disabled={disabled || opening !== null} hint={hint} onPress={() => onPress(item)} />
        </View>
      ))}
      {hidden > 0 && (
        <Foot>
          <TextButton
            icon="chevron-down"
            color={recent.length > FIRST ? undefined : theme.muted}
            label={recent.length > FIRST ? `Show all ${recent.length + older.length}` : `${older.length} older, quiet for over a year`}
            onPress={() => setAll(true)}
          />
        </Foot>
      )}
      {found?.more && hidden === 0 && (
        <Foot>
          <Text style={[text.small, { color: theme.muted }]}>There are more. These have the newest activity.</Text>
        </Foot>
      )}
      {problems.length > 0 && (
        <Foot>
          <View accessibilityRole="alert" style={styles.problems}>
            {problems.map((problem) => (
              <Text key={problem} style={[text.small, { color: theme.muted }]}>
                {problem}
              </Text>
            ))}
          </View>
          <TextButton label={loading ? "Trying…" : "Try again"} disabled={loading} onPress={() => void load()} />
        </Foot>
      )}
    </>
  );
}

const Foot = ({ children }: { children: ReactNode }) => <View style={styles.foot}>{children}</View>;

function Row({ item, old, now, busy, disabled, hint, onPress }: { item: AssignedItem; old: boolean; now: number; busy: boolean; disabled: boolean; hint: string; onPress: () => void }) {
  const theme = useTheme();
  const progress = progressOf(item);
  const labels = item.labels.slice(0, MAX_LABELS);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[item.title, factsOf(item, now), ...progress.map((p) => p.text), ...labels.map((l) => l.name)].filter(Boolean).join(", ")}
      accessibilityHint={hint}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? theme.raised : undefined }]}
    >
      <Icon name={item.ticket ? "bookmark" : "issue-opened"} size={18} color={old ? theme.muted : theme.accent} />
      <View style={styles.words}>
        <Text numberOfLines={2} style={old ? [text.body, { color: theme.muted }] : [text.strong, { color: theme.text }]}>
          {item.title}
        </Text>
        <Text numberOfLines={1} style={[text.small, { color: theme.muted }]}>
          {factsOf(item, now)}
        </Text>
        {progress.map((step) => (
          <View key={step.text} style={styles.fact}>
            <Icon name={step.icon} size={13} color={step.own ? theme.accent : theme.muted} />
            <Text numberOfLines={1} style={[text.small, styles.shrink, { color: step.own ? theme.accent : theme.muted, fontWeight: step.own ? "600" : "400" }]}>
              {step.text}
            </Text>
          </View>
        ))}
        {labels.length > 0 && (
          <View style={styles.labels}>
            {labels.map((label) => (
              <View key={label.name} style={styles.fact}>
                <View style={[styles.dot, { backgroundColor: labelColor(label.color, theme.muted) }]} />
                <Text numberOfLines={1} style={[styles.label, { color: theme.muted }]}>
                  {label.name}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
      {busy ? <ActivityIndicator size="small" color={theme.accent} accessibilityLabel="Opening" /> : <Icon name="chevron-right" color={theme.muted} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 56, paddingHorizontal: 16, paddingVertical: 12 },
  words: { flex: 1, gap: 3 },
  shrink: { flexShrink: 1 },
  fact: { flexDirection: "row", alignItems: "center", gap: 5, maxWidth: "100%" },
  labels: { flexDirection: "row", flexWrap: "wrap", columnGap: 12, rowGap: 3 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  label: { fontSize: 12, fontWeight: "600", flexShrink: 1 },
  foot: { minHeight: 44, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 6, gap: 4 },
  problems: { gap: 2 },
});
