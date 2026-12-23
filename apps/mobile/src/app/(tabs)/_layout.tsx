import { useFocusEffect } from "expo-router";
import { Tabs } from "expo-router/js-tabs";
import { useCallback } from "react";
import type { ColorValue } from "react-native";

import { useAuth } from "../../auth/AuthProvider";
import { countForYou } from "../../inbox/logic";
import { prSource } from "../../inbox/source";
import type { Role } from "../../inbox/types";
import { ActivityContext, useActivity } from "../../inbox/useActivity";
import { InboxContext, useInbox } from "../../inbox/useInbox";
import { useTheme } from "../../theme";
import { Icon, type IconName } from "../../ui";

const tabIcon = (name: IconName) =>
  function TabIcon({ color }: { color: ColorValue }) {
    return <Icon name={name} size={22} color={color as string} />;
  };

const ICONS = { author: tabIcon("git-pull-request"), reviewer: tabIcon("eye"), projects: tabIcon("repo"), claude: tabIcon("sparkle-fill"), settings: tabIcon("gear") };

// Both lists live here, so the tabs can count them, and signing out forgets them.
export default function TabsLayout() {
  const theme = useTheme();
  const { signOut } = useAuth();
  const inbox = useInbox(prSource, signOut);
  const activity = useActivity(prSource, signOut);
  const { visit } = activity;
  // At the start, and on the way back from a run that may have been pushed or discarded.
  useFocusEffect(useCallback(() => visit(), [visit]));

  const badge = (title: string, count: number) => (count > 0 ? { tabBarBadge: count, tabBarAccessibilityLabel: `${title}, ${count} waiting for you` } : {});
  const listTab = (role: Role, title: string) => ({ title, tabBarIcon: ICONS[role], ...badge(title, countForYou(inbox.lists[role].items ?? [], role)) });

  return (
    <InboxContext value={inbox}>
      <ActivityContext value={activity}>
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
          <Tabs.Screen name="claude" options={{ title: "Claude", tabBarIcon: ICONS.claude, ...badge("Claude", activity.waiting.length) }} />
          <Tabs.Screen name="settings" options={{ title: "Settings", tabBarIcon: ICONS.settings }} />
        </Tabs>
      </ActivityContext>
    </InboxContext>
  );
}
