import { chooseAgent, useAgent } from "./agent";
import { type Agent, AGENTS, readyAgents } from "./agents";
import type { SetupReport } from "./inbox/types";
import { Segmented } from "./Segmented";

/** The AIs that are set up in this repository, to change between without a trip to the settings. Nothing to see when there is only one. */
export function AgentSwitch({ setup, disabled }: { setup: SetupReport | undefined; disabled?: boolean }) {
  const { id } = useAgent();
  const ready = readyAgents(setup);
  if (ready.filter((a) => a.id !== id).length === 0) return null;
  // The user's own stays in the row, also where it isn't set up yet.
  return <Segmented role="radio" label="The AI you use" options={ready.some((a) => a.id === id) ? toOptions(ready) : toOptions([AGENTS[id], ...ready])} value={id} onChange={chooseAgent} disabled={disabled} />;
}

const toOptions = (agents: readonly Agent[]) => agents.map(({ id, name, price }) => ({ key: id, label: name, hint: price }));
