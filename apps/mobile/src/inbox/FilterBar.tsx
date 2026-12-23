import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";

import { Chip } from "../Segmented";
import { useTheme } from "../theme";
import { Icon } from "../ui";
import { BADGE_LABEL } from "./logic";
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
      <View style={[styles.search, { backgroundColor: theme.raised }]}>
        <Icon name="search" color={theme.muted} />
        <TextInput
          accessibilityLabel="Filter by title, repository or number"
          placeholder="Title, repository or number"
          placeholderTextColor={theme.muted}
          value={query}
          onChangeText={onQuery}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          style={[styles.input, { color: theme.text }]}
        />
        {query !== "" && (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear the search" hitSlop={14} onPress={() => onQuery("")}>
            <Icon name="x-circle-fill" color={theme.muted} />
          </Pressable>
        )}
      </View>
      {badges.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.chips}>
          {badges.map((each) => (
            <Chip key={each} label={BADGE_LABEL[each]} hint={`Show only ${BADGE_LABEL[each]}`} on={each === badge} onPress={() => onBadge(each === badge ? null : each)} />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { gap: 2 },
  search: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 46, borderRadius: 999, paddingHorizontal: 16 },
  input: { flex: 1, fontSize: 16, minHeight: 44, paddingVertical: 0 },
  chips: { gap: 6 },
});
