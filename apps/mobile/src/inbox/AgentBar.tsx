
import { AgentScope, useAgent } from "../agent";
import { go } from "../go";
import { markOf } from "../mark";
import { DockBar } from "./DockBar";
import { isActive, runLabel } from "./logic";
import type { PrDetail, RunView } from "./types";
import { useElapsed } from "./useRun";

/** Always in reach at the bottom of a PR: ask, follow, review, or set up. */
export function AgentBar(props: { pr: PrDetail; run: RunView | null; onAsk: () => void }) {
  // Work that is there has the colour of who did it. A new request has that of the user's choice.
  return props.run && isActive(props.run.state) ? (
    <AgentScope agent={props.run.agent}>
      <Bar {...props} />
    </AgentScope>
  ) : (
    <Bar {...props} />
  );
}

function Bar({ pr, run, onAsk }: { pr: PrDetail; run: RunView | null; onAsk: () => void }) {
  const { name: ai } = useAgent();
  const active = run !== null && isActive(run.state);
  const staged = run?.state === "staged";
  const elapsed = useElapsed(run?.createdAt, active && !staged);

  if (active) {
    const stage = run.stages?.find((s) => s.state === "running")?.label;
    return (
      <DockBar
        agent
        icon="check-circle-fill"
        solid={staged}
        mark={staged ? undefined : markOf(run.state)}
        label={runLabel(run)}
        hint={staged ? "Read it, then push it to the PR" : `${elapsed} · ${stage ?? "you can leave this page"}`}
        onPress={() => go({ pathname: "/run/[id]", params: { id: run.id, branch: pr.head.branch } })}
      />
    );
  }
  if (pr.setup.ready) return <DockBar icon="sparkle-fill" label={`Ask ${ai}`} hint="Change something, or just ask" onPress={onAsk} />;
  return (
    <DockBar
      agent
      icon="tools"
      label={`Set up ${ai}`}
      hint={`Not ready in ${pr.head.owner}/${pr.head.repo} yet`}
      onPress={() => go({ pathname: "/setup/[id]", params: { id: pr.id } })}
    />
  );
}
