import { router } from "expo-router";

import { go } from "../go";
import { DockBar } from "./DockBar";
import { isActive, runLabel } from "./logic";
import type { PrDetail, RunView } from "./types";
import { useElapsed } from "./useRun";

/** Always in reach at the bottom of a PR: ask, follow, review, or set up. */
export function ClaudeBar({ pr, run, onAsk }: { pr: PrDetail; run: RunView | null; onAsk: () => void }) {
  const active = run !== null && isActive(run.state);
  const staged = run?.state === "staged";
  const elapsed = useElapsed(run?.createdAt, active && !staged);

  if (active) {
    const stage = run.stages?.find((s) => s.state === "running")?.label;
    return (
      <DockBar
        icon="check-circle-fill"
        solid={staged}
        working={!staged}
        label={runLabel(run)}
        hint={staged ? "Read it, then push it to the PR" : `${elapsed} · ${stage ?? "you can leave this page"}`}
        onPress={() => go({ pathname: "/run/[id]", params: { id: run.id, branch: pr.head.branch } })}
      />
    );
  }
  if (pr.setup.ready) return <DockBar icon="sparkle-fill" label="Ask Claude" hint="Change something, or just ask" onPress={onAsk} />;
  return (
    <DockBar
      icon="tools"
      label="Set up Claude"
      hint={`Not ready in ${pr.head.owner}/${pr.head.repo} yet`}
      onPress={() => go({ pathname: "/setup/[id]", params: { id: pr.id } })}
    />
  );
}
