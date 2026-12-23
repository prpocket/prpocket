import { StyleSheet } from "react-native";

import { ModeSwitch } from "../../../ModeSwitch";
import { PageScroll, Screen } from "../../../page";

export default function ProfileScreen() {
  return (
    <Screen>
      <PageScroll contentContainerStyle={styles.content}>
        <ModeSwitch />
      </PageScroll>
    </Screen>
  );
}

const styles = StyleSheet.create({ content: { padding: 14, gap: 10 } });
