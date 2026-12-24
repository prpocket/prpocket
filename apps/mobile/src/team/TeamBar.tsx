import { AgentScope } from "../agent";
import { go } from "../go";
import { DockBar } from "../inbox/DockBar";
import { atWork, type TeamLine, teamLabel } from "./team";

/** In place of the bar that asks an AI, while a team is on this pull request or issue. */
export function TeamBar({ team }: { team: TeamLine }) {
  const { state } = team;
  const open = () => go({ pathname: "/team/[id]", params: { id: team.id } });
  if (state === "working") {
    return (
      <AgentScope agent={atWork(team)}>
        <DockBar agent mark="working" icon="people" label="Your team is at work" hint={teamLabel(team)} onPress={open} />
      </AgentScope>
    );
  }
  if (state === "plan") return <DockBar solid icon="tasklist" label={teamLabel(team)} hint="Read it, then the Coder starts" onPress={open} />;
  if (state === "paused") return <DockBar icon="alert" label={teamLabel(team)} hint={team.problem?.message ?? "See what happened"} onPress={open} />;
  return <DockBar solid icon="people" label="Your team is done" hint={team.why === "open" ? "Something is left open" : "Read the change, then push it"} onPress={open} />;
}
