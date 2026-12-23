import { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { go } from "../go";
import { useTheme } from "../theme";
import { Icon, SectionTitle, text } from "../ui";
import { type AssignedItem, type AssignedJira, byAge, nameless, pageOf } from "./assigned";
import { AssignedName } from "./AssignedName";
import { AssignedRows } from "./AssignedRows";
import { LoadNote } from "./LoadNote";
import { knownNow } from "./remember";
import { prSource } from "./source";
import type { AssignedLook } from "./useAssigned";

/** The user's assigned work, at the top of their projects. Nothing at all when there is none. */
export function AssignedCard({ assigned }: { assigned: AssignedLook }) {
  const theme = useTheme();
  const [opening, setOpening] = useState<AssignedItem | null>(null);
  const [naming, setNaming] = useState<AssignedJira | null>(null);
  const { found, error, loading, now, load } = assigned;
  const unnamed = found ? nameless(found) : [];

  const open = async (item: AssignedItem) => {
    const known = knownNow();
    const page = pageOf(item);
    if (page) {
      const id = known.ids.get(page.id) ?? page.id;
      const { owner, repo, number, title } = item;
      if (page.kind === "pull") return go({ pathname: "/pr/[id]", params: { id } });
      known.glimpses.set(id, { owner, repo, number, title }, 0);
      return go({ pathname: "/issue/[id]", params: { id } });
    }
    setOpening(item);
    try {
      const { id } = await prSource.openTicket(item, item.ticket ?? "");
      go({ pathname: "/issue/[id]", params: { id } });
    } catch (e) {
      Alert.alert("Could not open it", e instanceof Error ? e.message : "Something went wrong.");
    }
    setOpening(null);
  };

  const items = found?.items.length ?? 0;
  const problem = (found?.problems.length ?? 0) > 0;
  return (
    <>
      {!found && <LoadNote problem={error && `What is assigned to you could not be read. ${error}`} loading={loading} now={now} onRetry={() => void load()} />}
      {(items > 0 || problem) && (
        <>
          <SectionTitle count={byAge(found?.items ?? [], now).recent.length || undefined}>Assigned to you</SectionTitle>
          <View style={[styles.box, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <AssignedRows assigned={assigned} opening={opening} hint="Opens it" onPress={(item) => void open(item)} />
          </View>
        </>
      )}
      {unnamed.map((jira) => (
        <Pressable
          key={jira.host}
          accessibilityRole="button"
          onPress={() => setNaming(jira)}
          style={({ pressed }) => [styles.ask, { backgroundColor: pressed ? theme.raised : theme.accentSoft }]}
        >
          <Icon name="person" size={18} color={theme.accent} />
          <Text style={[text.small, styles.grow, { color: theme.text }]}>
            Who are you on {jira.host}? Say it once, and the tickets assigned to you show up here.
          </Text>
          <Icon name="chevron-right" color={theme.accent} />
        </Pressable>
      ))}
      {naming && (
        <AssignedName
          project={naming.project}
          onClose={() => setNaming(null)}
          onChanged={() => {
            setNaming(null);
            void load();
          }}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, overflow: "hidden" },
  ask: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10 },
  grow: { flex: 1 },
});
