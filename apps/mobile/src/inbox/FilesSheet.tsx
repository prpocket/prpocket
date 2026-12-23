import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "../theme";
import { Icon, text } from "../ui";
import { countComments } from "./draft";
import { Sheet } from "./Sheet";
import type { PrFiles } from "./types";

interface Props {
  files: PrFiles["files"];
  isViewed: (file: PrFiles["files"][number]) => boolean;
  /** Unposted comments, by path. */
  comments: ReadonlyMap<string, number>;
  onPick: (index: number) => void;
  onClose: () => void;
}

/** Every changed file, to go straight to one of them. */
export function FilesSheet({ files, isViewed, comments, onPick, onClose }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Sheet title={`${files.filter(isViewed).length} of ${files.length} viewed`} close="Close" list onClose={onClose}>
      <FlatList
        data={files}
        keyExtractor={(file) => file.path}
        initialNumToRender={20}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        renderItem={({ item: file, index }) => {
          const viewed = isViewed(file);
          const written = comments.get(file.path) ?? 0;
          const slash = file.path.lastIndexOf("/") + 1;
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${file.path}, ${file.additions} added, ${file.deletions} removed${viewed ? ", viewed" : ""}${written > 0 ? `, ${countComments(written)} not posted` : ""}`}
              onPress={() => onPick(index)}
              style={({ pressed }) => [styles.file, { borderColor: theme.border, opacity: pressed ? 0.5 : 1 }]}
            >
              <Icon name={viewed ? "check-circle-fill" : "circle"} size={18} color={viewed ? theme.success : theme.muted} />
              <View style={styles.grow}>
                <Text style={[text.strong, { color: viewed ? theme.muted : theme.text }]}>{file.path.slice(slash)}</Text>
                {slash > 0 && <Text style={[styles.folder, { color: theme.muted }]}>{file.path.slice(0, slash - 1)}</Text>}
                {written > 0 && <Text style={[text.small, { color: theme.accent }]}>{countComments(written)} not posted</Text>}
              </View>
              <Text style={[styles.count, { color: theme.success }]}>+{file.additions}</Text>
              <Text style={[styles.count, { color: theme.danger }]}>−{file.deletions}</Text>
            </Pressable>
          );
        }}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 16 },
  file: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 56, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  grow: { flex: 1 },
  folder: { fontSize: 13 },
  count: { fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
});
