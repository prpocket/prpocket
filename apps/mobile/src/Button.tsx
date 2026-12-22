import { ActivityIndicator, Pressable, StyleSheet, Text } from "react-native";

import { useTheme } from "./theme";

export function Button({ label, onPress, busy = false, disabled = false }: { label: string; onPress: () => void; busy?: boolean; disabled?: boolean }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy || disabled, busy }}
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: theme.accent, opacity: disabled ? 0.4 : pressed || busy ? 0.7 : 1 }]}
    >
      {busy ? (
        <ActivityIndicator color={theme.onAccent} />
      ) : (
        <Text style={[styles.label, { color: theme.onAccent }]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 48, minWidth: 200, borderRadius: 10, paddingHorizontal: 20, alignItems: "center", justifyContent: "center" },
  label: { fontSize: 17, fontWeight: "600" },
});
