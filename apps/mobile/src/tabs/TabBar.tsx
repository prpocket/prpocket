import { Tabs } from "expo-router/js-tabs";
import { StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Glass } from "../glass";
import { TabRoom } from "../page";
import { useTheme } from "../theme";
import { Icon } from "../ui";
import { spokenTitle, type Tab } from "./types";

const HEIGHT = 64;

/** Android and web: the same floating bar, frosted. */
export function TabBar({ tabs }: { tabs: Tab[] }) {
  const theme = useTheme();
  const bottom = Math.max(useSafeAreaInsets().bottom, 14);
  return (
    <TabRoom value={HEIGHT + bottom}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarStyle: [styles.bar, { bottom }],
          tabBarItemStyle: styles.item,
          tabBarBackground: () => <Glass style={styles.glass} />,
          tabBarInactiveTintColor: theme.muted,
          tabBarBadgeStyle: { backgroundColor: theme.accentStrong, color: "#ffffff" },
          tabBarHideOnKeyboard: true,
        }}
      >
        {tabs.map((tab) => (
          <Tabs.Screen
            key={tab.name}
            name={tab.name}
            options={{
              title: tab.title,
              tabBarActiveTintColor: tab.claude ? theme.claude : theme.accent,
              tabBarIcon: ({ color }) => <Icon name={tab.icon} size={22} color={color as string} />,
              tabBarBadge: tab.count || undefined,
              tabBarAccessibilityLabel: spokenTitle(tab),
            }}
          />
        ))}
      </Tabs>
    </TabRoom>
  );
}

const styles = StyleSheet.create({
  bar: { position: "absolute", left: 14, right: 14, height: HEIGHT, paddingBottom: 0, borderTopWidth: 0, backgroundColor: "transparent", elevation: 0 },
  item: { paddingVertical: 6 },
  glass: { flex: 1, borderRadius: HEIGHT / 2 },
});
