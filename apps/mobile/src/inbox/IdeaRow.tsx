import { ScrollView, StyleSheet } from "react-native";

import { Chip } from "../Segmented";
import type { Idea } from "./ideas";

/** A row of things to ask, to start from. */
export function IdeaRow({ ideas, onPick }: { ideas: Idea[]; onPick: (idea: Idea) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" accessibilityLabel="Ideas" contentContainerStyle={styles.row}>
      {ideas.map((idea) => (
        <Chip key={idea.label} label={idea.label} on={false} onPress={() => onPick(idea)} />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ row: { gap: 8 } });
