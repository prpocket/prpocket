import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, useColorScheme, View } from "react-native";

import { AuthProvider, useAuth } from "../auth/AuthProvider";
import { usePush } from "../push/push";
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
          card: theme.card,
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
  const { session } = useAuth();
  const theme = useTheme();
  usePush(Boolean(session));
  useWelcome(session?.user.id);
  if (session === undefined) {
    return (
      <View style={{ flex: 1, justifyContent: "center", backgroundColor: theme.background }}>
        <ActivityIndicator accessibilityLabel="Loading" color={theme.accent} />
      </View>
    );
  }
  return (
    <Stack screenOptions={{ headerShadowVisible: false, headerStyle: { backgroundColor: theme.background }, headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Protected guard={session !== null}>
        <Stack.Screen name="(tabs)" options={{ title: "Inbox", headerShown: false }} />
        <Stack.Screen name="pr/[id]" options={{ title: "" }} />
        <Stack.Screen name="pr/[id]/files" options={{ title: "Changes" }} />
        <Stack.Screen name="project/[owner]/[repo]" options={{ title: "" }} />
        <Stack.Screen name="issue/[id]" options={{ title: "Issue" }} />
        <Stack.Screen name="run/[id]" options={{ title: "Claude run" }} />
        <Stack.Screen name="setup/[id]" options={{ title: "Set up Claude" }} />
        <Stack.Screen name="welcome" options={{ title: "Welcome", headerShown: false }} />
      </Stack.Protected>
      <Stack.Protected guard={session === null}>
        <Stack.Screen name="sign-in" options={{ title: "Sign in", headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}
