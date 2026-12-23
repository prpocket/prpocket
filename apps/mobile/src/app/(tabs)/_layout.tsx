import { useFocusEffect } from "expo-router";

import { useAgent } from "../../agent";
import { useAuth } from "../../auth/AuthProvider";
import { isWorking } from "../../inbox/history";
import { countForYou } from "../../inbox/logic";
import { prSource } from "../../inbox/source";
import type { Role } from "../../inbox/types";
import { ActivityContext, useActivity } from "../../inbox/useActivity";
import { InboxContext, useInbox } from "../../inbox/useInbox";
import { AgentWorks } from "../../page";
import { TabBar } from "../../tabs/TabBar";

// The lists live here, so the tabs can count them, and signing out forgets them.
export default function TabsLayout() {
  const { name: ai } = useAgent();
  const { signOut } = useAuth();
  const inbox = useInbox(prSource, signOut);
  const activity = useActivity(prSource, signOut);
  const { watch } = activity;
  // At the start, and on the way back from a run that may have been pushed or discarded.
  useFocusEffect(watch);

  const count = (role: Role) => countForYou(inbox.lists[role].items ?? [], role);
  return (
    <InboxContext value={inbox}>
      <ActivityContext value={activity}>
        <AgentWorks value={activity.working.some((run) => isWorking(run.state))}>
          <TabBar
            tabs={[
              { name: "(mine)", title: "My PRs", icon: "git-pull-request", sf: { default: "arrow.triangle.pull", selected: "arrow.triangle.pull" }, count: count("author") },
              { name: "review", title: "To review", icon: "eye", sf: { default: "eye", selected: "eye.fill" }, count: count("reviewer") },
              { name: "projects", title: "Projects", icon: "repo", sf: { default: "folder", selected: "folder.fill" } },
              { name: "claude", title: `${ai}`, icon: "sparkle-fill", sf: { default: "sparkles", selected: "sparkles" }, agent: true, count: activity.waiting.length },
              { name: "settings", title: "Settings", icon: "gear", sf: { default: "gearshape", selected: "gearshape.fill" } },
            ]}
          />
        </AgentWorks>
      </ActivityContext>
    </InboxContext>
  );
}
