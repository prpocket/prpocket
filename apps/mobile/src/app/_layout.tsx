import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, useColorScheme, View } from "react-native";

import { useAgent, useStoredAgent } from "../agent";
import { AuthProvider, useAuth } from "../auth/AuthProvider";
import { useHeader } from "../header";
import { inDemo } from "../inbox/demo-mode";
import { useStoredLater } from "../inbox/useLater";
import { useStoredMode } from "../mode";
import { usePush } from "../push/push";
import { useStoredTeamPick } from "../team/pick";
import { useTheme } from "../theme";
import { useWelcome } from "../welcome";

export default function RootLayout() {
  const scheme = useColorScheme();
  const theme = useTheme();
  const navigation = scheme === "dark" ? DarkTheme : DefaultTheme;
  return (
    <ThemeProvider
      value={{
        ...navigation,
        colors: {
          ...navigation.colors,
          background: theme.background,
          card: theme.background,
          text: theme.text,
          border: theme.border,
          primary: theme.accent,
        },
      }}
    >
      <AuthProvider>
        <Screens />
      </AuthProvider>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}

function Screens() {
  const { name: ai } = useAgent();
  const { session } = useAuth();
  const theme = useTheme();
  const header = useHeader();
  usePush(Boolean(session) && !inDemo());
  useStoredAgent(session?.user.id);
  useStoredMode(session?.user.id);
  useStoredLater(session?.user.id);
  useStoredTeamPick(session?.user.id);
  useWelcome(session?.user.id);
  if (session === undefined) {
    return (
      <View style={{ flex: 1, justifyContent: "center", backgroundColor: theme.background }}>
        <ActivityIndicator accessibilityLabel="Loading" color={theme.accent} />
      </View>
    );
  }
  return (
    <Stack screenOptions={header}>
      <Stack.Protected guard={session !== null}>
        <Stack.Screen name="(tabs)" options={{ title: "Home", headerShown: false }} />
        <Stack.Screen name="pr/[id]" options={{ title: "" }} />
        <Stack.Screen name="pr/[id]/files" options={{ title: "Changes" }} />
        <Stack.Screen name="project/[owner]/[repo]" options={{ title: "" }} />
        <Stack.Screen name="project/[owner]/[repo]/changes" options={{ title: "What's new" }} />
        <Stack.Screen name="person/[login]" options={{ title: "" }} />
        <Stack.Screen name="issue/[id]" options={{ title: "Issue" }} />
        <Stack.Screen name="run/[id]" options={{ title: `${ai} run` }} />
        <Stack.Screen name="team/[id]" options={{ title: "Team" }} />
        <Stack.Screen name="compare/[id]" options={{ title: "Compare" }} />
        <Stack.Screen name="setup/[id]" options={{ title: `Set up ${ai}` }} />
        <Stack.Screen name="settings/index" options={{ title: "Settings" }} />
        <Stack.Screen name="welcome" options={{ title: "Welcome", headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={session === null}>
        <Stack.Screen name="sign-in" options={{ title: "Sign in", headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}
