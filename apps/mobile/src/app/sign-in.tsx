import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { Screen } from "../page";
import { useTheme } from "../theme";
import { Card, Icon, type IconName, text, markColor, isAgents } from "../ui";

const POINTS: [IconName, string][] = [
  ["inbox", "See which pull requests need you, yours and those to review"],
  ["sparkle-fill", "Ask Claude, Codex or Gemini for a fix, from anywhere"],
  ["shield-check", "Nothing is pushed until you've read it"],
];

export default function SignInScreen() {
  const theme = useTheme();
  const { signIn, signingIn, error, tryDemo } = useAuth();
  return (
    <Screen>
      <SafeAreaView style={styles.screen}>
        <ScrollView alwaysBounceVertical={false} contentContainerStyle={styles.main}>
          <Image source={require("../../assets/icon.png")} style={styles.logo} accessibilityIgnoresInvertColors />
          <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>
            PRPocket
          </Text>
          <Card>
            {POINTS.map(([icon, label]) => (
              <View key={label} style={styles.point}>
                <View style={[styles.badge, { backgroundColor: isAgents(icon) ? theme.agentSoft : theme.accentSoft }]}>
                  <Icon name={icon} size={18} color={markColor(icon, theme)} />
                </View>
                <Text style={[text.body, styles.grow, { color: theme.text }]}>{label}</Text>
              </View>
            ))}
          </Card>
        </ScrollView>
        {error && (
          <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[text.body, { color: theme.danger }]}>
            {error}
          </Text>
        )}
        <Button icon="mark-github" label="Sign in with GitHub" busy={signingIn} onPress={() => void signIn()} />
        <Button kind="quiet" icon="eye" label="Look around with made-up data" disabled={signingIn} onPress={() => void tryDemo()} />
      </SafeAreaView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24, gap: 16 },
  main: { flexGrow: 1, justifyContent: "center", gap: 18 },
  logo: { width: 84, height: 84, borderRadius: 22 },
  badge: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 36, fontWeight: "800", marginBottom: 8 },
  point: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 2 },
  grow: { flex: 1 },
});
