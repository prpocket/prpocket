import { StyleSheet, Text, View } from "react-native";

import { Button } from "../Button";
import { type Theme, useTheme } from "../theme";
import { Card, Icon, type IconName, text } from "../ui";
import type { NextAction, NextStep as Step } from "./next";

const look = (tone: Step["tone"], theme: Theme): [IconName, string, string] =>
  tone === "act" ? ["arrow-right", theme.accent, "Next step"]
  : tone === "wait" ? ["hourglass", theme.warning, "Waiting"]
  : ["check-circle-fill", theme.success, "All good"];

const ICON: Record<NextAction["kind"], IconName> = {
  ask: "sparkle-fill",
  run: "eye",
  tab: "comment-discussion",
  url: "link-external",
  update: "sync",
  squash: "git-commit",
  setup: "tools",
  review: "code-review",
  rerun: "sync", manage: "tools",
};

/** The one thing worth doing now, and why. */
export function NextStep({ step, onAction, busy = false }: { step: Step; onAction: (action: NextAction) => void; busy?: boolean }) {
  const theme = useTheme();
  const [icon, color, label] = look(step.tone, theme);
  const { action, also } = step;
  return (
    <Card>
      <View accessible accessibilityLabel={`${label}. ${step.title}. ${step.why}`} style={styles.row}>
        <View style={styles.icon}>
          <Icon name={icon} size={18} color={color} />
        </View>
        <View style={styles.words}>
          <Text style={[text.small, { color, fontWeight: "600" }]}>{label}</Text>
          <Text style={[text.strong, { color: theme.text }]}>{step.title}</Text>
          <Text style={[text.small, { color: theme.muted }]}>{step.why}</Text>
        </View>
      </View>
      {action && <Button claude={action.kind === "ask" || action.kind === "setup"} icon={ICON[action.kind]} label={action.label} kind={step.tone === "act" ? "primary" : "quiet"} busy={busy} onPress={() => onAction(action)} />}
      {also && <Button claude={also.kind === "ask" || also.kind === "setup"} icon={ICON[also.kind]} label={also.label} kind="quiet" disabled={busy} onPress={() => onAction(also)} />}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 12 },
  icon: { paddingTop: 1 },
  words: { flex: 1, gap: 3 },
});
