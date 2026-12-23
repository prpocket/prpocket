import { useState } from "react";
import { Alert, StyleSheet, Text, TextInput } from "react-native";

import { Button } from "../Button";
import { Sheet } from "../inbox/Sheet";
import { useTheme } from "../theme";
import { text } from "../ui";
import { MAX_PLAN } from "./team";

interface Props {
  plan: string;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onApprove: (plan: string) => void;
}

/** Changes the plan before the Coder follows it. */
export function PlanSheet({ plan, busy, error, onClose, onApprove }: Props) {
  const theme = useTheme();
  const [now, setNow] = useState(plan);
  const over = Math.max(0, now.trim().length - MAX_PLAN);
  const close = () => {
    if (busy) return;
    if (now === plan) return onClose();
    Alert.alert("Leave without saving?", "What you changed in the plan is lost.", [
      { text: "Keep writing", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: onClose },
    ]);
  };
  return (
    <Sheet title="Edit the plan" onClose={close}>
      {(error || over > 0) && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error ?? `Too long by ${over} characters.`}
        </Text>
      )}
      <Text style={[text.small, { color: theme.muted }]}>The Coder follows it as you leave it here, and the Reviewer compares the change with it.</Text>
      <TextInput
        accessibilityLabel="The plan"
        multiline
        scrollEnabled={false}
        editable={!busy}
        value={now}
        onChangeText={setNow}
        style={[styles.field, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]}
      />
      <Button icon="check" label="Approve this plan" busy={busy} disabled={now.trim() === "" || over > 0} onPress={() => onApprove(now)} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  field: { minHeight: 240, fontSize: 16, lineHeight: 24, textAlignVertical: "top", padding: 14, borderWidth: 1, borderRadius: 22 },
});
