import { ActivityIndicator, Pressable, StyleSheet, Text } from "react-native";

import { useTheme } from "./theme";
import { Icon, type IconName } from "./ui";

interface Props {
  label: string;
  onPress: () => void;
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  /** Shares a row equally with other buttons. */
  fill?: boolean;
  kind?: "primary" | "quiet";
}

export function Button({ label, onPress, icon, busy = false, disabled = false, fill = false, kind = "primary" }: Props) {
  const theme = useTheme();
  const color = kind === "primary" ? "#ffffff" : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: busy || disabled, busy }}
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        fill && styles.fill,
        {
          backgroundColor: kind === "primary" ? theme.accentStrong : theme.raised,
          transform: pressed ? [{ scale: 0.97 }] : [],
          opacity: disabled ? 0.4 : pressed || busy ? 0.75 : 1,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={color} />
      ) : (
        <>
          {icon && <Icon name={icon} size={18} color={color} />}
          <Text style={[styles.label, { color }]}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 50, borderRadius: 999, paddingHorizontal: 20, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  fill: { flex: 1 },
  label: { flexShrink: 1, textAlign: "center", fontSize: 16, fontWeight: "600" },
});
