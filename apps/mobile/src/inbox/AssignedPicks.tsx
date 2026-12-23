import { StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { SectionTitle, text } from "../ui";
import { type AssignedItem, byAge, pointTo } from "./assigned";
import { AssignedRows } from "./AssignedRows";
import type { AssignedLook } from "./useAssigned";
import type { PointedLook } from "./usePointed";

/** Assigned work that the AI's box can be about with one tap. */
export function AssignedPicks({ assigned, look }: { assigned: AssignedLook; look: PointedLook }) {
  const theme = useTheme();
  const { found, loading, now } = assigned;
  if (!found) return loading ? <Text style={[text.small, { color: theme.muted }]}>Looking for what is assigned to you…</Text> : null;
  const { items, problems } = found;
  if (items.length + problems.length === 0) return null;
  const opening = look.busy ? (items.find((item) => pointTo(item).pointed.text === look.pointed?.text) ?? null) : null;
  const pick = (item: AssignedItem) => {
    const { pointed, into } = pointTo(item);
    void look.open(pointed, into);
  };
  return (
    <>
      <SectionTitle count={byAge(items, now).recent.length || undefined}>Assigned to you</SectionTitle>
      <View style={[styles.box, { backgroundColor: theme.card, borderColor: theme.border }]}>
        <AssignedRows assigned={assigned} opening={opening} disabled={look.busy} hint="Starts from it" onPress={pick} />
      </View>
      <SectionTitle>Or paste a link</SectionTitle>
    </>
  );
}

const styles = StyleSheet.create({
  box: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, overflow: "hidden" },
});
