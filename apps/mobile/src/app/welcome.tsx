import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AgentPicker } from "../AgentPicker";
import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { chooseMode, useMode } from "../mode";
import { ModePicker } from "../ModePicker";
import { Screen } from "../page";
import { useTheme } from "../theme";
import { Card, Icon, type IconName, text, TextButton, markColor, isAgents } from "../ui";
import { noteWelcomed } from "../welcome";

const CARDS: { icon: IconName; title: string; points: [IconName, string, string][]; /** A choice that goes above the points. */ picks?: "ai" | "mode" }[] = [
  {
    icon: "inbox",
    title: "See whose turn it is",
    points: [
      ["git-pull-request", "My PRs", "The pull requests you opened. Those that need something from you come first."],
      ["eye", "To review", "Other people's pull requests that wait for your review."],
      ["repo", "Projects", "Everything open in the projects you add, also what you have no part in yet."],
    ],
  },
  {
    icon: "sparkle-fill",
    title: "Which AI do you use?",
    picks: "ai",
    points: [["key", "Your own key", "You save it in your GitHub, never here. You can choose another AI in Settings at any time."]],
  },
  {
    icon: "repo-forked",
    title: "It works in your own fork",
    points: [
      ["sparkle-fill", "A copy that is yours", "Ask for a fix, and the AI prepares it on a separate branch in your fork. Each fork needs a short setup once, and the app shows you how."],
      ["shield-check", "You decide", "You read the change first. Nothing is pushed or posted without your confirmation."],
      ["git-merge", "Never merged for you", "PRPocket doesn't merge pull requests."],
    ],
  },
  {
    icon: "rocket",
    title: "How do you mostly work?",
    picks: "mode",
    points: [["arrow-switch", "Both is fine", "Switch with one tap at the top of the first tab, or in your profile. What waits on the other side is counted there."]],
  },
];

/** A few cards about how the app works. Shown after the first sign-in, and from Settings. */
export default function WelcomeScreen() {
  const theme = useTheme();
  const { session } = useAuth();
  const userId = session?.user.id;
  const mode = useMode();
  const [step, setStep] = useState(0);
  // Opening it is enough: closing it halfway must not bring it back.
  useEffect(() => {
    if (userId) void noteWelcomed(userId);
  }, [userId]);

  const card = CARDS[step];
  const last = step === CARDS.length - 1;
  /** What the last card shows counts as the answer, also when nothing was tapped. */
  const finish = (to: "/" | "/projects") => {
    chooseMode(mode);
    router.dismissTo(to);
  };
  return (
    <Screen>
      <SafeAreaView style={styles.screen}>
        <View style={styles.top}>
          {step > 0 ? <TextButton icon="chevron-left" label="Back" onPress={() => setStep(step - 1)} /> : <View />}
          <TextButton label={last ? "Close" : "Skip"} onPress={() => router.back()} />
        </View>
        <ScrollView key={step} contentContainerStyle={styles.card}>
          <View style={[styles.badge, { backgroundColor: isAgents(card.icon) ? theme.agentSoft : theme.accentSoft }]}>
            <Icon name={card.icon} size={30} color={markColor(card.icon, theme)} />
          </View>
          <Text accessibilityRole="header" accessibilityLabel={`${card.title}. Card ${step + 1} of ${CARDS.length}`} style={[styles.title, { color: theme.text }]}>
            {card.title}
          </Text>
          {card.picks === "ai" && <AgentPicker />}
          {card.picks === "mode" && <ModePicker />}
          <Card>
            {card.points.map(([icon, name, explained]) => (
              <View key={name} accessible style={styles.point}>
                <Icon name={icon} size={20} color={markColor(icon, theme)} />
                <View style={styles.grow}>
                  <Text style={[text.strong, { color: theme.text }]}>{name}</Text>
                  <Text style={[text.body, { color: theme.muted }]}>{explained}</Text>
                </View>
              </View>
            ))}
          </Card>
        </ScrollView>
        <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.dots}>
          {CARDS.map(({ title }, i) => (
            <View key={title} style={[styles.dot, i === step && styles.here, { backgroundColor: i === step ? theme.accent : theme.border }]} />
          ))}
        </View>
        {last ? (
          <>
            <Button icon="repo" label="Add a project" onPress={() => finish("/projects")} />
            <Button kind="quiet" label={mode === "maintaining" ? "See what waits for my review" : "Go to my pull requests"} onPress={() => finish("/")} />
          </>
        ) : (
          <Button label="Next" onPress={() => setStep(step + 1)} />
        )}
      </SafeAreaView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 20, gap: 12 },
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 44 },
  card: { flexGrow: 1, justifyContent: "center", gap: 20, paddingVertical: 12 },
  badge: { width: 60, height: 60, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 28, fontWeight: "800", lineHeight: 34 },
  point: { flexDirection: "row", gap: 14, paddingVertical: 4 },
  grow: { flex: 1, gap: 2 },
  dots: { flexDirection: "row", justifyContent: "center", gap: 8, paddingBottom: 4 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  here: { width: 22 },
});
