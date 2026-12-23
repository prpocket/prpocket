import { Stack, useLocalSearchParams } from "expo-router";

import { ProfilePage } from "../../profile/ProfilePage";

export default function PersonScreen() {
  const { login } = useLocalSearchParams<{ login: string }>();
  return (
    <>
      <Stack.Screen options={{ title: login }} />
      <ProfilePage key={login} login={login} />
    </>
  );
}
