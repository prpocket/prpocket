import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useAgent } from "../agent";
import { useAuth } from "../auth/AuthProvider";
import { Segmented } from "../Segmented";
import { useTheme } from "../theme";
import { text } from "../ui";
import { modelHint, type ModelPick, MODELS, readModel } from "./models";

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

/** How strong a model the AI uses, and what that means for the user's limits. */
export function ModelChoice({ model, onModel, disabled = false, automatic }: { model: ModelPick; onModel: (model: ModelPick) => void; disabled?: boolean; /** What "Automatic" means here, when the app picks. */ automatic?: string }) {
  const agent = useAgent();
  const theme = useTheme();
  return (
    <View style={styles.all}>
      <Segmented role="radio" label={`${agent.name}'s model`} options={MODELS.map(({ model: key, label }) => ({ key, label, hint: modelHint(key, agent) }))} value={model} onChange={onModel} disabled={disabled} />
      <Text style={[text.small, styles.hint, { color: theme.muted }]}>Model: {(model === "automatic" && automatic) || modelHint(model, agent)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: 6 },
  hint: { paddingHorizontal: 4 },
});
