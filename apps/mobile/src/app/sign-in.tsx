import { StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { Icon, type IconName, text } from "../ui";

const POINTS: [IconName, string][] = [
  ["inbox", "See which pull requests need you, yours and those to review"],
  ["sparkle-fill", "Ask Claude for a fix, from anywhere"],
  ["shield-check", "Nothing is pushed until you've read it"],
];

export default function SignInScreen() {
  const theme = useTheme();
  const { signIn, signingIn, error } = useAuth();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={styles.main}>
        <View style={[styles.logo, { backgroundColor: theme.accent }]}>
          <Icon name="git-pull-request" size={34} color={theme.onAccent} />
        </View>
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
          PRPocket
        </Text>
        {POINTS.map(([icon, label]) => (
          <View key={label} style={styles.point}>
            <Icon name={icon} size={20} color={theme.accent} />
            <Text style={[text.body, styles.grow, { color: theme.text }]}>{label}</Text>
          </View>
        ))}
      </View>
      {error && (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[text.body, { color: theme.danger }]}>
          {error}
        </Text>
      )}
      <Button icon="mark-github" label="Sign in with GitHub" busy={signingIn} onPress={() => void signIn()} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24, gap: 16 },
  main: { flex: 1, justifyContent: "center", gap: 18 },
  logo: { width: 72, height: 72, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 36, fontWeight: "800", marginBottom: 8 },
  point: { flexDirection: "row", alignItems: "center", gap: 14 },
  grow: { flex: 1 },
});
