import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { useTheme } from "../theme";
import { Icon, text, TextButton } from "../ui";
import { addReply, insertReply, readReplies, type Reply } from "./replies";

// Someone else signing in on this phone gets their own.
const keyOf = (userId: string) => `prpocket-replies-${userId}`;

/** When the account is deleted. */
export const forgetReplies = (userId: string): Promise<void> => SecureStore.deleteItemAsync(keyOf(userId)).catch(() => undefined);

interface Props {
  body: string;
  onBody: (body: string) => void;
  disabled: boolean;
}

/** Under a text box: texts to insert with one tap, and saving what was just written. */
export function SavedReplies({ body, onBody, disabled }: Props) {
  const theme = useTheme();
  const { session } = useAuth();
  const key = keyOf(session?.user.id ?? "none");
  const [replies, setReplies] = useState<Reply[] | null>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let current = true;
    SecureStore.getItemAsync(key).then(
      (stored) => current && setReplies(readReplies(stored)),
      () => current && setReplies(readReplies(null)),
    );
    return () => {
      current = false;
    };
  }, [key]);

  if (!replies) return null;
  const save = (next: Reply[]) => {
    setReplies(next);
    // If the phone can't store it, the list still works until the sheet closes.
    SecureStore.setItemAsync(key, JSON.stringify(next)).catch(() => undefined);
  };
  const added = addReply(replies, body, "check");

  return (
    <View style={styles.all}>
      <View style={styles.bar}>
        <TextButton icon={open ? "chevron-down" : "chevron-right"} label="Saved replies" onPress={() => setOpen(!open)} />
        {open && replies.length > 0 && <TextButton label={editing ? "Done" : "Edit"} onPress={() => setEditing(!editing)} />}
      </View>
      {open &&
        replies.map((reply) => (
          <Pressable
            key={reply.id}
            accessibilityRole="button"
            accessibilityLabel={editing ? `Delete: ${reply.text}` : reply.text}
            accessibilityHint={editing ? undefined : "Adds this to your text"}
            disabled={disabled}
            onPress={() => (editing ? save(replies.filter((r) => r.id !== reply.id)) : onBody(insertReply(body, reply.text)))}
            style={({ pressed }) => [styles.reply, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: theme.border }]}
          >
            <Text numberOfLines={3} style={[text.small, styles.grow, { color: theme.text }]}>
              {reply.text}
            </Text>
            <Icon name={editing ? "trash" : "plus"} color={editing ? theme.danger : theme.accent} />
          </Pressable>
        ))}
      {open && added && <TextButton icon="bookmark" label="Save my text as a reply" disabled={disabled} onPress={() => save(addReply(replies, body, Crypto.randomUUID()) ?? replies)} />}
      {open && replies.length === 0 && !added && <Text style={[text.small, { color: theme.muted }]}>Write something above to save it here.</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: 8 },
  bar: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 4 },
  reply: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 8 },
  grow: { flex: 1 },
});
