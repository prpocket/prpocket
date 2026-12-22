import { ScrollView, StyleSheet, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { useTheme } from "../theme";

export default function SignInScreen() {
  const theme = useTheme();
  const { signIn, signingIn, error } = useAuth();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
          PRPocket
        </Text>
        <Text style={[styles.body, { color: theme.muted }]}>
          Your open pull requests, and what needs you, in one inbox.
        </Text>
        {error && (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.body, { color: theme.danger }]}>
            {error}
          </Text>
        )}
        <Button label="Sign in with GitHub" busy={signingIn} onPress={() => void signIn()} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  title: { fontSize: 34, fontWeight: "700" },
  body: { fontSize: 17, textAlign: "center" },
});
