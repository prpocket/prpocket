import { useFocusEffect } from "expo-router";
import { useEffect } from "react";

import { useAgent } from "../../agent";
import { useAuth } from "../../auth/AuthProvider";
import { isWorking } from "../../inbox/history";
import { countForYou } from "../../inbox/logic";
import { prSource } from "../../inbox/source";
import { ActivityContext, useActivity } from "../../inbox/useActivity";
import { InboxContext, useInbox } from "../../inbox/useInbox";
import { useUnread } from "../../inbox/useNews";
import { startIn, useMode } from "../../mode";
import { firstMode, type Mode, MODES } from "../../modes";
import { MODE_ICON } from "../../ModeSwitch";
import { AgentWorks } from "../../page";
import { TabBar } from "../../tabs/TabBar";
import type { Tab } from "../../tabs/types";

const SF: Record<Mode, Tab["sf"]> = {
  contributing: { default: "arrow.triangle.pull", selected: "arrow.triangle.pull" },
  maintaining: { default: "eye", selected: "eye.fill" },
};

// The lists live here, so the tabs can count them, and signing out forgets them.
export default function TabsLayout() {
  const { name: ai } = useAgent();
  const { signOut } = useAuth();
  const inbox = useInbox(prSource, signOut);
  const unread = useUnread();
  const activity = useActivity(prSource, signOut);
  const { watch } = activity;
  // At the start, and on the way back from a run that may have been pushed or discarded.
  useFocusEffect(watch);

  const mode = useMode();
  const { list, role } = MODES[mode];
  const { author, reviewer } = inbox.lists;
  const first = firstMode(author.items, reviewer.items);
  useEffect(() => {
    if (first) startIn(first);
  }, [first]);

  return (
    <InboxContext value={inbox}>
      <ActivityContext value={activity}>
        <AgentWorks value={activity.working.some((run) => isWorking(run.state)) || activity.teams.some((team) => team.state === "working")}>
          <TabBar
            tabs={[
              // One tab with two faces: Apple's tab bar draws every tab anew when one of them appears or disappears.
              { name: "(mine)", title: list, icon: MODE_ICON[mode], sf: SF[mode], count: countForYou(inbox.lists[role].items ?? [], role) },
              { name: "projects", title: "Projects", icon: "repo", sf: { default: "folder", selected: "folder.fill" } },
              { name: "claude", title: `${ai}`, icon: "sparkle-fill", sf: { default: "sparkles", selected: "sparkles" }, agent: true, count: activity.count },
              { name: "inbox", title: "Inbox", icon: "inbox", sf: { default: "tray", selected: "tray.fill" }, count: unread },
              { name: "me", title: "Profile", icon: "person", sf: { default: "person.crop.circle", selected: "person.crop.circle.fill" } },
            ]}
          />
        </AgentWorks>
      </ActivityContext>
    </InboxContext>
  );
}
