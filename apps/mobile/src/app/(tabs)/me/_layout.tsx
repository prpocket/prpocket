import { Pressable, StyleSheet } from "react-native";

import { go } from "../../../go";
import { TabStack } from "../../../tabs/TabStack";
import { useTheme } from "../../../theme";
import { Icon } from "../../../ui";

export default function ProfileLayout() {
  return <TabStack title="Profile" right={Gear} />;
}

function Gear() {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Settings" hitSlop={12} onPress={() => go("/settings")} style={styles.gear}>
      <Icon name="gear" size={22} color={theme.accent} />
    </Pressable>
  );
}

const styles = StyleSheet.create({ gear: { paddingHorizontal: 8 } });
