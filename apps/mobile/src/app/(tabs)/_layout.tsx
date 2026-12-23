import { useAuth } from "../../auth/AuthProvider";
import { countForYou } from "../../inbox/logic";
import { prSource } from "../../inbox/source";
import type { Role } from "../../inbox/types";
import { InboxContext, useInbox } from "../../inbox/useInbox";
import { TabBar } from "../../tabs/TabBar";

// Both lists live here, so the tabs can count them, and signing out forgets them.
export default function TabsLayout() {
  const { signOut } = useAuth();
  const inbox = useInbox(prSource, signOut);
  const count = (role: Role) => countForYou(inbox.lists[role].items ?? [], role);
  return (
    <InboxContext value={inbox}>
      <TabBar
        tabs={[
          { name: "(mine)", title: "My PRs", icon: "git-pull-request", sf: { default: "arrow.triangle.pull", selected: "arrow.triangle.pull" }, count: count("author") },
          { name: "review", title: "To review", icon: "eye", sf: { default: "eye", selected: "eye.fill" }, count: count("reviewer") },
          { name: "projects", title: "Projects", icon: "repo", sf: { default: "folder", selected: "folder.fill" } },
          { name: "settings", title: "Settings", icon: "gear", sf: { default: "gearshape", selected: "gearshape.fill" } },
        ]}
      />
    </InboxContext>
  );
}
