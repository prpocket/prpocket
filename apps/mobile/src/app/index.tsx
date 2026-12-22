import { Stack } from "expo-router";
import { ActivityIndicator, Alert, Pressable, RefreshControl, SectionList, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { USE_SAMPLE_DATA } from "../config";
import { groupInbox, timeAgo } from "../inbox/logic";
import { PrCard } from "../inbox/PrCard";
import { prSource } from "../inbox/source";
import { useInbox } from "../inbox/useInbox";
import { useTheme } from "../theme";
import { Icon, SectionTitle } from "../ui";

export default function InboxScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { signOut } = useAuth();
  const { items, syncedAt, now, error, refreshing, refresh, retry, loadMore } = useInbox(prSource, signOut);

  const confirmSignOut = () =>
    Alert.alert("Sign out?", "You can sign in again with GitHub.", [
      { text: "Cancel", style: "cancel" },
      { text: "Sign out", style: "destructive", onPress: () => void signOut() },
    ]);

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable accessibilityRole="button" accessibilityLabel="Sign out" hitSlop={12} onPress={confirmSignOut} style={styles.signOut}>
              <Icon name="sign-out" size={20} color={theme.accent} />
            </Pressable>
          ),
        }}
      />
      {USE_SAMPLE_DATA && (
        <Text style={[styles.banner, { backgroundColor: theme.notice, color: theme.onNotice }]}>
          Sample data. These are not your pull requests.
        </Text>
      )}
      {items === null ? (
        <View style={styles.center}>
          {error ? (
            <>
              <Text accessibilityRole="alert" style={[styles.body, { color: theme.danger }]}>
                {error}
              </Text>
              <Button label="Try again" onPress={retry} />
            </>
          ) : (
            <>
              <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading pull requests" />
              <Text style={[styles.body, { color: theme.muted }]}>
                Loading your pull requests. The first sync with GitHub can take a moment.
              </Text>
            </>
          )}
        </View>
      ) : (
        <SectionList
          sections={groupInbox(items)}
          stickySectionHeadersEnabled={false}
          renderSectionHeader={({ section }) => <SectionTitle count={section.data.length}>{section.title}</SectionTitle>}
          keyExtractor={(pr) => pr.id}
          renderItem={({ item }) => <PrCard pr={item} now={now} openable={!USE_SAMPLE_DATA} />}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 12 }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={theme.accent} />}
          onEndReached={loadMore}
          ListHeaderComponent={
            <>
              {error && (
                <Text accessibilityRole="alert" style={[styles.body, { color: theme.danger }]}>
                  {error}
                </Text>
              )}
              {syncedAt && (
                <Text style={[styles.synced, { color: theme.muted }]}>Synced {timeAgo(syncedAt, now)}</Text>
              )}
            </>
          }
          ListEmptyComponent={
            <View style={styles.center}>
              <Text style={[styles.body, { color: theme.muted }]}>No open pull requests. Pull down to check again.</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  banner: { fontSize: 14, fontWeight: "600", textAlign: "center", padding: 10 },
  center: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  list: { flexGrow: 1, padding: 14, gap: 10 },
  synced: { fontSize: 13, paddingHorizontal: 4 },
  body: { fontSize: 16, textAlign: "center" },
  signOut: { paddingHorizontal: 8 },
});
