import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Icon, type IconName, SectionTitle, text } from "../ui";
import { filterWorks, type Work, workLabel } from "./auto";
import { SearchBox } from "./SearchBox";
import { Sheet } from "./Sheet";

export const WORK_ICON: Record<Work["kind"], IconName> = { mine: "git-pull-request", review: "eye", issue: "issue-opened" };
const TITLE: Record<Work["kind"], string> = { mine: "My pull requests", review: "To review", issue: "Issues" };

/** Chooses what Claude works on. */
export function WorkSheet({ works, chosen, onChoose, onClose }: { works: Work[]; chosen: string | undefined; onChoose: (work: Work) => void; onClose: () => void }) {
  const theme = useTheme();
  const [query, setQuery] = useState("");
  const found = filterWorks(works, query);
  return (
    <Sheet title="What is it about?" onClose={onClose}>
      <SearchBox value={query} onChange={setQuery} placeholder="Title, repository or number" />
      {found.length === 0 && <Text style={[text.body, styles.none, { color: theme.muted }]}>Nothing matches.</Text>}
      {(["mine", "review", "issue"] as const).map((kind) => {
        const some = found.filter((w) => w.kind === kind);
        return (
          some.length > 0 && (
            <View key={kind} style={styles.group}>
              <SectionTitle count={some.length}>{TITLE[kind]}</SectionTitle>
              {some.map((work) => (
                <Pressable
                  key={work.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: work.id === chosen }}
                  accessibilityLabel={`${work.title}, ${workLabel(work)}`}
                  onPress={() => onChoose(work)}
                  style={({ pressed }) => [styles.row, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: work.id === chosen ? theme.claude : theme.border }]}
                >
                  <Icon name={WORK_ICON[kind]} size={18} color={theme.muted} />
                  <View style={styles.grow}>
                    <Text numberOfLines={2} style={[text.strong, { color: theme.text }]}>
                      {work.title}
                    </Text>
                    <Text numberOfLines={1} style={[text.small, { color: theme.muted }]}>
                      {workLabel(work)}
                    </Text>
                  </View>
                  {work.id === chosen && <Icon name="check" size={18} color={theme.claude} />}
                </Pressable>
              ))}
            </View>
          )
        );
      })}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  none: { textAlign: "center", paddingVertical: 24 },
  group: { gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, padding: 14 },
  grow: { flex: 1 },
});
