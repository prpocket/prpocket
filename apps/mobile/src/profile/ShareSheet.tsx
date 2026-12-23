import { Share, StyleSheet, Text } from "react-native";

import { Button } from "../Button";
import { Sheet } from "../inbox/Sheet";
import { useTheme } from "../theme";
import { Card, text } from "../ui";
import { type Profile, shareText } from "./profile";

/** Shows the user the exact words before the phone asks where they go. */
export function ShareSheet({ profile, onClose }: { profile: Profile; onClose: () => void }) {
  const theme = useTheme();
  const message = shareText(profile);
  return (
    <Sheet title="Share your profile" close="Close" onClose={onClose}>
      <Card>
        <Text selectable style={[text.body, { color: theme.text }]}>
          {message}
        </Text>
      </Card>
      <Text style={[text.small, styles.note, { color: theme.muted }]}>Only what everyone can see on GitHub. Next you choose where it goes.</Text>
      <Button icon="share-android" label="Share this text" onPress={() => void Share.share({ message }).catch(() => undefined)} />
    </Sheet>
  );
}

const styles = StyleSheet.create({ note: { paddingHorizontal: 6 } });
