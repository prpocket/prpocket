import { NativeTabs } from "expo-router/native-tabs";

import { useTheme } from "../theme";
import { spokenTitle, type Tab } from "./types";

/** Apple's own tab bar: glass on iOS 26, and it steps aside while the user reads. */
export function TabBar({ tabs }: { tabs: Tab[] }) {
  const theme = useTheme();
  return (
    <NativeTabs tintColor={theme.accent} badgeBackgroundColor={theme.accentStrong} minimizeBehavior="onScrollDown">
      {tabs.map((tab) => (
        <NativeTabs.Trigger key={tab.name} name={tab.name} accessibilityLabel={spokenTitle(tab)}>
          {"image" in tab.look ? (
            <NativeTabs.Trigger.Icon src={tab.look.image} renderingMode="template" selectedColor={theme.accent} />
          ) : (
            <NativeTabs.Trigger.Icon sf={tab.look.sf} selectedColor={tab.agent ? theme.agentMark : theme.accent} />
          )}
          <NativeTabs.Trigger.Label selectedStyle={{ color: tab.agent ? theme.agent : theme.accent }}>{tab.title}</NativeTabs.Trigger.Label>
          {/* With any text at all the badge shows, also when it is hidden. */}
          <NativeTabs.Trigger.Badge hidden={!tab.count}>{tab.count ? String(tab.count) : ""}</NativeTabs.Trigger.Badge>
        </NativeTabs.Trigger>
      ))}
    </NativeTabs>
  );
}
