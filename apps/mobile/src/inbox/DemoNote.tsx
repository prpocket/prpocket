import { StyleSheet, Text, View } from "react-native";

import { useAgent } from "../agent";
import { useAuth } from "../auth/AuthProvider";
import { useTheme } from "../theme";
import { text, TextButton } from "../ui";
import { inDemo } from "./demo-mode";

/** On top of the lists: none of this is real, and how to get to what is. */
export function DemoNote() {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const { signOut } = useAuth();
  if (!inDemo()) return null;
  return (
    <View style={[styles.note, { backgroundColor: theme.notice }]}>
      <Text style={[text.small, { color: theme.onNotice }]}>This is a demo with made-up data. Try anything: nothing is sent to GitHub or {ai}.</Text>
      <TextButton icon="mark-github" color={theme.onNotice} label="Sign in to see your own" onPress={() => void signOut()} />
    </View>
  );
}

const styles = StyleSheet.create({
  note: { borderRadius: 22, padding: 14, gap: 4 },
});
