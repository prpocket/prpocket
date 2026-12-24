import { type ReactNode, useState } from "react";
import { RefreshControl, StyleSheet, Text, View } from "react-native";

import { Button } from "../Button";
import { LoadNote } from "../inbox/LoadNote";
import { Skeleton } from "../inbox/Skeleton";
import { PageScroll, Screen } from "../page";
import { useTheme } from "../theme";
import { openLink, text, TextButton } from "../ui";
import { MergedCard } from "./MergedCard";
import { isPerson, personUrl } from "./profile";
import { Missing, ProfileView } from "./ProfileView";
import { useMerged } from "./useMerged";
import { useProfile } from "./useProfile";

/** The page of one person: the user's own without a `login`. `children` go above everything else, and show while it loads. */
export function ProfilePage({ login, children }: { login?: string; children?: ReactNode }) {
  const theme = useTheme();
  const { profile, at, error, loading, now, load } = useProfile(login);
  const lately = useMerged(login === undefined);
  const [pulled, setPulled] = useState(false);
  const refresh = async () => {
    setPulled(true);
    await Promise.all([load(), lately.load()]);
    setPulled(false);
  };
  return (
    <Screen>
      <PageScroll contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={pulled} onRefresh={() => void refresh()} tintColor={theme.accent} />}>
        {children}
        {profile ? (
          <>
            <LoadNote problem={error} loading={loading && !pulled} at={at} now={now} onRetry={() => void load()} />
            <ProfileView profile={profile} onRetry={() => void refresh()}>
              {lately.merged && <MergedCard merged={lately.merged} now={lately.now} />}
              {lately.failed && !error && <Missing what="What was merged lately" onRetry={() => void lately.load()} />}
            </ProfileView>
          </>
        ) : error ? (
          <View style={styles.problem}>
            <Text accessibilityRole="alert" style={[text.body, styles.middle, { color: theme.muted }]}>
              {error}
            </Text>
            <Button label="Try again" busy={loading} onPress={() => void load()} />
            {login !== undefined && isPerson(login) && <TextButton link icon="mark-github" label="Open on GitHub" onPress={() => openLink(personUrl(login))} />}
          </View>
        ) : (
          <Skeleton page label="Loading the profile" cards={3} />
        )}
      </PageScroll>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, gap: 10, paddingBottom: 28 },
  problem: { alignItems: "center", gap: 14, paddingVertical: 60, paddingHorizontal: 20 },
  middle: { textAlign: "center" },
});
