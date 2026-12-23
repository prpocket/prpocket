import type { ReactNode } from "react";
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTheme } from "../theme";
import { text, TextButton } from "../ui";

interface Props {
  title: string;
  action?: ReactNode;
  /** The word on the button that closes it. */
  close?: string;
  onClose: () => void;
  /** The content is a list that scrolls by itself. */
  list?: boolean;
  children: ReactNode;
}

/** A page that slides up over the screen, for writing something. */
export function Sheet({ title, action, close = "Cancel", onClose, list = false, children }: Props) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  // On iOS the sheet starts below the notch and the ScrollView makes room for the keyboard. On Android neither happens.
  const android = Platform.OS === "android";
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" enabled={android} style={[styles.sheet, { backgroundColor: theme.background }]}>
        <View style={[styles.bar, android && { paddingTop: insets.top + 12 }]}>
          <View style={styles.side}>
            <TextButton label={close} onPress={onClose} />
          </View>
          <Text accessibilityRole="header" style={[text.strong, { color: theme.text }]}>
            {title}
          </Text>
          <View style={[styles.side, styles.end]}>{action}</View>
        </View>
        {list ? (
          children
        ) : (
          <ScrollView
            automaticallyAdjustKeyboardInsets
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
          >
            {children}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  bar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, minHeight: 64 },
  side: { flex: 1, alignItems: "flex-start" },
  end: { alignItems: "flex-end" },
  content: { paddingHorizontal: 16, paddingTop: 4, gap: 10 },
});
