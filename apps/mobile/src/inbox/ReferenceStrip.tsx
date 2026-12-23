import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { useAgent } from "../agent";
import { go } from "../go";
import { useTheme } from "../theme";
import { Icon, text, TextButton } from "../ui";
import { TAKES_VIDEO } from "./pickReferences";
import { uploadNote } from "./references";
import type { References } from "./useReferences";

/** What the user added, each with a way to take it off again. */
export function ReferenceStrip({ references: { items, adding, remove }, busy }: { references: References; busy: boolean }) {
  const theme = useTheme();
  if (items.length === 0 && !adding) return null;
  let pictures = 0;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.strip}>
      {items.map(({ key, kind, uri }) => {
        const name = kind === "video" ? "Video" : `Picture ${++pictures}`;
        return (
          <View key={key} style={styles.item}>
            <Image source={{ uri }} accessible accessibilityLabel={name} style={[styles.picture, { backgroundColor: theme.raised }]} />
            {kind === "video" && (
              <View style={styles.video}>
                <Icon name="play" size={14} color="#ffffff" />
              </View>
            )}
            <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${name.toLowerCase()}`} accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => remove(key)} style={styles.remove}>
              <View style={[styles.cross, { backgroundColor: theme.text }]}>
                <Icon name="x" size={14} color={theme.card} />
              </View>
            </Pressable>
          </View>
        );
      })}
      {adding && (
        <View style={[styles.picture, styles.center, { backgroundColor: theme.raised }]}>
          <ActivityIndicator color={theme.agent} accessibilityLabel="Getting it ready" />
        </View>
      )}
    </ScrollView>
  );
}

export function AddReferences({ references: { adding, canAdd, add }, busy }: { references: References; busy: boolean }) {
  const theme = useTheme();
  const disabled = busy || adding || !canAdd;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={TAKES_VIDEO ? "Add pictures or a video" : "Add pictures"}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={add}
      style={({ pressed }) => [styles.add, { backgroundColor: theme.raised, opacity: pressed || disabled ? 0.5 : 1 }]}
    >
      <Icon name="paperclip" size={16} color={theme.text} />
    </Pressable>
  );
}

/** Where they go, or why they can't go along. */
export function ReferenceNote({ references: { items, problem, blocked, setupPage } }: { references: References }) {
  const agent = useAgent();
  const theme = useTheme();
  return (
    <>
      {problem && (
        <Text accessibilityRole="alert" style={[text.small, styles.note, { color: theme.danger }]}>
          {problem}
        </Text>
      )}
      {items.length > 0 && blocked === null && <Text style={[text.small, styles.note, { color: theme.muted }]}>{uploadNote(agent)}</Text>}
      {items.length > 0 && blocked !== null && (
        <View style={[styles.blocked, { backgroundColor: theme.notice }]}>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.onNotice }]}>
            {blocked === "others"
              ? "Pictures only go along on your own pull requests and issues. Remove them to ask about this one."
              : "Pictures need the newer PRPocket workflow in your repository. Update it, or remove them."}
          </Text>
          {blocked === "workflow" && setupPage && <TextButton icon="sync" color={theme.onNotice} label="Update the workflow" onPress={() => go(setupPage)} />}
        </View>
      )}
    </>
  );
}

const SIZE = 72;
const styles = StyleSheet.create({
  strip: { gap: 4 },
  item: { paddingTop: 6, paddingRight: 8 },
  picture: { width: SIZE, height: SIZE, borderRadius: 18 },
  center: { alignItems: "center", justifyContent: "center", marginTop: 6 },
  video: { position: "absolute", left: 6, bottom: 6, width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.6)" },
  // The cross is small, the place to tap is not.
  remove: { position: "absolute", top: 0, right: 0, width: 44, height: 44, alignItems: "flex-end" },
  cross: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  add: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  note: { paddingHorizontal: 6 },
  blocked: { borderRadius: 22, padding: 14, gap: 6 },
});
