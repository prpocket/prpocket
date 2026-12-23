import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { useAgent } from "../agent";
import { useTheme } from "../theme";
import { Card, Icon, type IconName, openLink, text, TextButton } from "../ui";
import type { Attachment } from "./logic";
import { attachCheckup, checkupSummary, sortCheckup } from "./review";
import type { CheckupItem } from "./types";
import type { Checkup } from "./useCheckup";

/** What the project expects of a pull request, in one line until it is opened. */
export function CheckupCard({ checkup, onAsk }: { checkup: Checkup; onAsk?: (a: Attachment) => void }) {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const { items, failed, retry } = checkup;

  if (failed) return <TextButton label="The checkup didn't load. Try again" icon="sync" color={theme.muted} onPress={retry} />;
  if (!items) {
    return (
      <Card>
        <View style={styles.row}>
          <ActivityIndicator size="small" color={theme.muted} />
          <Text style={[text.small, { color: theme.muted }]}>Checking what the project expects</Text>
        </View>
      </Card>
    );
  }
  if (items.length === 0) return null;

  const look = (status: CheckupItem["status"]): [IconName, string, string] =>
    status === "ok" ? ["check-circle-fill", theme.success, "Fine"]
    : status === "warn" ? ["alert", theme.warning, "To check"]
    : ["question", theme.muted, "Not checked"];
  const sorted = sortCheckup(items);
  const [icon, color] = look(sorted[0].status);

  return (
    <Card>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={[styles.row, styles.head]}>
        <Icon name={icon} size={18} color={color} />
        <Text style={[text.strong, styles.grow, { color: theme.text }]}>{checkupSummary(items)}</Text>
        <Icon name={open ? "chevron-up" : "chevron-down"} color={theme.muted} />
      </Pressable>
      {open &&
        sorted.map((item) => {
          const [itemIcon, itemColor, spoken] = look(item.status);
          const attachment = onAsk && attachCheckup(item);
          const { url } = item;
          return (
            <View key={item.id} style={[styles.item, { borderColor: theme.border }]}>
              <View accessible accessibilityLabel={`${spoken}. ${item.title}. ${item.detail}`} style={styles.itemText}>
                <Icon name={itemIcon} color={itemColor} />
                <View style={styles.grow}>
                  <Text style={[text.small, { color: theme.text, fontWeight: "600" }]}>{item.title}</Text>
                  <Text style={[text.small, { color: theme.muted }]}>{item.detail}</Text>
                </View>
              </View>
              {(attachment || url) && (
                <View style={styles.actions}>
                  {attachment && <TextButton label={`Ask ${ai}`} icon="sparkle-fill" onPress={() => onAsk(attachment)} />}
                  {url && <TextButton link label="Open" icon="link-external" color={theme.muted} onPress={() => openLink(url)} />}
                </View>
              )}
            </View>
          );
        })}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  // Fills the card's padding, so the whole line can be tapped.
  head: { minHeight: 48, margin: -12, padding: 12 },
  grow: { flex: 1 },
  item: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12, gap: 6 },
  itemText: { flexDirection: "row", gap: 10 },
  actions: { flexDirection: "row", gap: 24, paddingLeft: 26, minHeight: 32 },
});
