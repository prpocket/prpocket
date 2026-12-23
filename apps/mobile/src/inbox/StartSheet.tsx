import * as Crypto from "expo-crypto";
import { useRef, useState } from "react";
import { Text } from "react-native";

import { Button } from "../Button";
import { useTheme } from "../theme";
import { text } from "../ui";
import { ModelChoice, useModel } from "./ModelChoice";
import { type ModelPick, withModel } from "./models";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import type { RunView, StartOptions } from "./types";

interface Props {
  title: string;
  /** What Claude does, where, and who can read the answer. */
  about: string;
  action: string;
  prId: string;
  instruction: string;
  options: StartOptions;
  onClose: () => void;
  onStarted: (run: RunView) => void;
}

/** Before a ready-made question is sent: what happens, and with which model. */
export function StartSheet({ title, about, action, prId, instruction, options, onClose, onStarted }: Props) {
  const theme = useTheme();
  const [model, setModel] = useModel();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Kept for the same request, so a retry after a lost answer can't start Claude twice.
  const request = useRef<{ model: ModelPick | null; key: string }>({ model: null, key: "" });

  const start = async () => {
    if (request.current.model !== model) request.current = { model, key: Crypto.randomUUID() };
    setBusy(true);
    setError(null);
    try {
      onStarted(await prSource.startRun(prId, instruction, request.current.key, { ...options, ...withModel(model) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  };

  return (
    <Sheet title={title} onClose={() => !busy && onClose()}>
      {error && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error}
        </Text>
      )}
      <Text style={[text.body, { color: theme.text }]}>{about}</Text>
      <ModelChoice model={model} onModel={setModel} disabled={busy} />
      <Button icon="sparkle-fill" label={action} busy={busy} onPress={() => void start()} />
    </Sheet>
  );
}
