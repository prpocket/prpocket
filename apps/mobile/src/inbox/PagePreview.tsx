import { Stack } from "expo-router";
import { StyleSheet, Text, View } from "react-native";

import { Button } from "../Button";
import { PageScroll, Screen } from "../page";
import { useTheme } from "../theme";
import { Avatar, text } from "../ui";
import { Badges } from "./Badges";
import type { Glimpse } from "./known";
import { Skeleton } from "./Skeleton";

interface Props {
  /** What the list it was opened from said. */
  glimpse?: Glimpse;
  kind: "pull request" | "issue";
  problem: string | null;
  onRetry: () => void;
}

/** A pull request or issue before it has loaded, or when it can't be. */
export function PagePreview({ glimpse, kind, problem, onRetry }: Props) {
  const theme = useTheme();
  const number = glimpse ? `#${glimpse.number}` : "";
  return (
    <Screen>
      <Stack.Screen options={{ title: kind === "issue" ? `Issue ${number}` : number }} />
      <PageScroll contentContainerStyle={styles.content}>
        {glimpse && (
          <>
            <View style={styles.row}>
              <Avatar login={glimpse.owner} size={22} />
              <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.muted }]}>
                {glimpse.owner}/{glimpse.repo}
                {glimpse.author && ` · by ${glimpse.author}`}
              </Text>
            </View>
            <Text accessibilityRole="header" style={[text.title, { color: theme.text }]}>
              {glimpse.title}
            </Text>
            {glimpse.badges && <Badges badges={glimpse.badges} />}
          </>
        )}
        {problem ? (
          <View style={styles.problem}>
            <Text accessibilityRole="alert" style={[text.body, styles.middle, { color: theme.muted }]}>
              {problem}
            </Text>
            <Button label="Try again" onPress={onRetry} />
          </View>
        ) : (
          <Skeleton page cards={3} label={`Loading the ${kind}`} />
        )}
      </PageScroll>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, padding: 16, gap: 12, paddingBottom: 28 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
  middle: { textAlign: "center" },
  problem: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
});
