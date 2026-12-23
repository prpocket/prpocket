import { Stack } from "expo-router";
import { Pressable, StyleSheet } from "react-native";

import { go } from "../../../go";
import { ProfilePage } from "../../../profile/ProfilePage";
import { useTheme } from "../../../theme";
import { Icon } from "../../../ui";

export default function MyProfileScreen() {
  const theme = useTheme();
  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable accessibilityRole="button" accessibilityLabel="Settings" hitSlop={12} onPress={() => go("/settings")} style={styles.gear}>
              <Icon name="gear" size={22} color={theme.accent} />
            </Pressable>
          ),
        }}
      />
      {/* What goes between its tags shows above the profile. */}
      <ProfilePage />
    </>
  );
}

const styles = StyleSheet.create({ gear: { paddingHorizontal: 8 } });
