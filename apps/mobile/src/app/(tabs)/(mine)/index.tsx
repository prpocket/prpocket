import { ListScreen } from "../../../inbox/ListScreen";
import { useMode } from "../../../mode";
import { MODES } from "../../../modes";

export default function FirstScreen() {
  const { role } = MODES[useMode()];
  // Each list has its own search and filter.
  return <ListScreen key={role} role={role} />;
}
