import { useMode } from "../../../mode";
import { MODES } from "../../../modes";
import { ModeButton } from "../../../ModeSwitch";
import { TabStack } from "../../../tabs/TabStack";

/** A link to /review opens over the first page, so there is a way back. */
export const unstable_settings = { anchor: "index" };

/** The first tab: the list of the mode the user is in. */
export default function FirstLayout() {
  const mode = useMode();
  return <TabStack title={MODES[mode].list} right={ModeButton} />;
}
