import { ScrollView, StyleSheet, View } from "react-native";

import { Chip } from "../Segmented";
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
  return (
    <View style={styles.bar}>
      <SearchBox value={query} onChange={onQuery} placeholder="Title, repository or number" />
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
  chips: { gap: 6 },
});
