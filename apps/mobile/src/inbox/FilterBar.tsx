import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { BADGE_LABEL } from "./logic";
import { SearchBox } from "./SearchBox";
import type { Badge } from "./types";

interface Props {
  query: string;
  onQuery: (query: string) => void;
  /** The badges on the list, to choose from. */
  badges: Badge[];
  badge: Badge | null;
  onBadge: (badge: Badge | null) => void;
}

export function FilterBar({ query, onQuery, badges, badge, onBadge }: Props) {
  const theme = useTheme();
  return (
    <View style={styles.bar}>
      <SearchBox value={query} onChange={onQuery} placeholder="Title, repository or number" />
      {badges.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.chips}>
          {badges.map((each) => {
            const selected = each === badge;
            return (
              <Pressable
                key={each}
                accessibilityRole="button"
                accessibilityLabel={`Show only ${BADGE_LABEL[each]}`}
                accessibilityState={{ selected }}
                onPress={() => onBadge(selected ? null : each)}
                style={styles.target}
              >
                <View style={[styles.chip, { borderColor: selected ? theme.accent : theme.border, backgroundColor: selected ? theme.accentSoft : theme.card }]}>
                  <Text style={[styles.label, { color: selected ? theme.accent : theme.muted }]}>{BADGE_LABEL[each]}</Text>
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { gap: 2 },
  chips: { gap: 6 },
  // The chip looks small, but the whole height can be tapped.
  target: { minHeight: 44, justifyContent: "center" },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 5 },
  label: { fontSize: 13, fontWeight: "600" },
});
