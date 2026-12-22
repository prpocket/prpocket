import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, useColorScheme, View } from "react-native";

import { AuthProvider, useAuth } from "../auth/AuthProvider";
import { useTheme } from "../theme";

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
  if (session === undefined) {
    return (
      <View style={{ flex: 1, justifyContent: "center", backgroundColor: theme.background }}>
        <ActivityIndicator accessibilityLabel="Loading" color={theme.accent} />
      </View>
    );
  }
  return (
    <Stack>
      <Stack.Protected guard={session !== null}>
        <Stack.Screen name="index" options={{ title: "Inbox" }} />
        <Stack.Screen name="pr/[id]" options={{ title: "Pull request" }} />
      </Stack.Protected>
      <Stack.Protected guard={session === null}>
        <Stack.Screen name="sign-in" options={{ title: "Sign in", headerShown: false }} />
      </Stack.Protected>
    </Stack>
  );
}
