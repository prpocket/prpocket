import { Tabs } from "expo-router/js-tabs";
import type { ColorValue } from "react-native";

import { useAuth } from "../../auth/AuthProvider";
import { countForYou } from "../../inbox/logic";
import { prSource } from "../../inbox/source";
import type { Role } from "../../inbox/types";
import { InboxContext, useInbox } from "../../inbox/useInbox";
import { useTheme } from "../../theme";
import { Icon, type IconName } from "../../ui";

const tabIcon = (name: IconName) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Icon name={name} size={22} color={color as string} />;
  };

const ICONS = { author: tabIcon("git-pull-request"), reviewer: tabIcon("eye"), projects: tabIcon("repo"), settings: tabIcon("gear") };

// Both lists live here, so the tabs can count them, and signing out forgets them.
export default function TabsLayout() {
  const theme = useTheme();
  const { signOut } = useAuth();
  const inbox = useInbox(prSource, signOut);

  const listTab = (role: Role, title: string) => {
    const count = countForYou(inbox.lists[role].items ?? [], role);
    return {
      title,
      tabBarIcon: ICONS[role],
      ...(count > 0 ? { tabBarBadge: count, tabBarAccessibilityLabel: `${title}, ${count} waiting for you` } : {}),
    };
  };

  return (
    <InboxContext value={inbox}>
      <Tabs
        screenOptions={{
          headerShadowVisible: false,
          headerStyle: { backgroundColor: theme.background },
          tabBarStyle: { backgroundColor: theme.background, borderTopColor: theme.border },
          tabBarActiveTintColor: theme.accent,
          tabBarInactiveTintColor: theme.muted,
          tabBarBadgeStyle: { backgroundColor: theme.accent, color: theme.onAccent },
          tabBarHideOnKeyboard: true,
        }}
      >
        <Tabs.Screen name="index" options={listTab("author", "My PRs")} />
        <Tabs.Screen name="review" options={listTab("reviewer", "To review")} />
        <Tabs.Screen name="projects" options={{ title: "Projects", tabBarIcon: ICONS.projects }} />
        <Tabs.Screen name="settings" options={{ title: "Settings", tabBarIcon: ICONS.settings }} />
      </Tabs>
    </InboxContext>
  );
}
