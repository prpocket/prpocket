import { Tabs } from "expo-router/js-tabs";
import { Image, StyleSheet, View } from "react-native";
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
              tabBarActiveTintColor: tab.agent ? theme.agent : theme.accent,
              tabBarIcon: ({ color, focused }) => <TabIcon tab={tab} on={focused} color={color as string} />,
              tabBarBadge: tab.count || undefined,
              tabBarAccessibilityLabel: spokenTitle(tab),
            }}
          />
        ))}
      </Tabs>
    </TabRoom>
  );
}

/** The chosen one is filled, and sits on a soft pill as Android's own do. */
function TabIcon({ tab: { look, agent }, on, color }: { tab: Tab; on: boolean; color: string }) {
  const theme = useTheme();
  const state = on ? "selected" : "default";
  return (
    <View style={[styles.pill, on && { backgroundColor: agent ? theme.agentSoft : theme.accentSoft }]}>
      {"image" in look ? <Image accessible={false} source={look.image[state]} tintColor={color} style={styles.image} /> : <Icon name={look.icon[state]} size={22} color={color} />}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: "absolute", left: 14, right: 14, height: HEIGHT, paddingBottom: 0, borderTopWidth: 0, backgroundColor: "transparent", elevation: 0 },
  item: { paddingVertical: 6 },
  pill: { width: 52, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  image: { width: 24, height: 24 },
  glass: { flex: 1, borderRadius: HEIGHT / 2 },
});
