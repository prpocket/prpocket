import { Pressable, StyleSheet, TextInput, View } from "react-native";

import { useTheme } from "../theme";
import { Icon } from "../ui";

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** Also read out by screen readers. */
  placeholder: string;
}

export function SearchBox({ value, onChange, placeholder }: Props) {
  const theme = useTheme();
  return (
    <View style={[styles.box, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <Icon name="search" color={theme.muted} />
      <TextInput
        accessibilityLabel={`Search: ${placeholder}`}
        placeholder={placeholder}
        placeholderTextColor={theme.muted}
        value={value}
        onChangeText={onChange}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        style={[styles.input, { color: theme.text }]}
      />
      {value !== "" && (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear the search" hitSlop={14} onPress={() => onChange("")}>
          <Icon name="x-circle-fill" color={theme.muted} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, borderWidth: StyleSheet.hairlineWidth, borderRadius: 12, paddingHorizontal: 12 },
  input: { flex: 1, fontSize: 16, minHeight: 44, paddingVertical: 0 },
});
