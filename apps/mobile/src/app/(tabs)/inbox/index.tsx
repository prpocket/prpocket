import { StyleSheet, Text } from "react-native";

import { PageScroll, Screen } from "../../../page";
import { useTheme } from "../../../theme";
import { text } from "../../../ui";

export default function InboxScreen() {
  const theme = useTheme();
  return (
    <Screen>
      <PageScroll contentContainerStyle={styles.content}>
        <Text style={[text.body, { color: theme.muted }]}>No news yet.</Text>
      </PageScroll>
    </Screen>
  );
}

const styles = StyleSheet.create({ content: { padding: 14 } });
