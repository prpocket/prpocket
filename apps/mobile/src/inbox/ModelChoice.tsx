import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { useTheme } from "../theme";
import { text } from "../ui";
import { type ModelPick, MODELS, readModel } from "./models";

// Someone else signing in on this phone gets their own.
const keyOf = (userId: string) => `prpocket-model-${userId}`;

/** When the account is deleted. */
export const forgetModel = (userId: string): Promise<void> => SecureStore.deleteItemAsync(keyOf(userId)).catch(() => undefined);

/** The last choice made on this phone. `preset` goes before it, and is only remembered once the user picks it. */
export function useModel(preset?: ModelPick): [ModelPick, (model: ModelPick) => void] {
  const { session } = useAuth();
  const key = keyOf(session?.user.id ?? "none");
  const [stored, setStored] = useState<ModelPick>("automatic");
  const [picked, setPicked] = useState(preset);

  useEffect(() => {
    let current = true;
    SecureStore.getItemAsync(key).then(
      (value) => current && setStored(readModel(value)),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [key]);

  const pick = (model: ModelPick) => {
    setPicked(model);
    // If the phone can't store it, it still counts for this request.
    SecureStore.setItemAsync(key, model).catch(() => undefined);
  };
  return [picked ?? stored, pick];
}

/** How strong a model Claude uses, and what that means for the user's limits. */
export function ModelChoice({ model, onModel, disabled = false }: { model: ModelPick; onModel: (model: ModelPick) => void; disabled?: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.all}>
      <View accessibilityRole="radiogroup" accessibilityLabel="Claude's model" style={[styles.bar, { backgroundColor: theme.raised }]}>
        {MODELS.map((m) => {
          const on = m.model === model;
          return (
            <Pressable
              key={m.model}
              accessibilityRole="radio"
              accessibilityState={{ checked: on, disabled }}
              accessibilityHint={m.hint}
              disabled={disabled}
              onPress={() => onModel(m.model)}
              style={[styles.option, on && { backgroundColor: theme.card }]}
            >
              <Text style={[text.small, { color: on ? theme.text : theme.muted, fontWeight: "600" }]}>{m.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[text.small, styles.hint, { color: theme.muted }]}>Model: {MODELS.find((m) => m.model === model)?.hint}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: 6 },
  bar: { flexDirection: "row", borderRadius: 12, padding: 3 },
  option: { flex: 1, minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 10 },
  hint: { paddingHorizontal: 4 },
});
