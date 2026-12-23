import { useAgent } from "../../../agent";
import { TabStack } from "../../../tabs/TabStack";

export default function ClaudeLayout() {
  const { name: ai } = useAgent();
  return <TabStack title={`${ai}`} />;
}
