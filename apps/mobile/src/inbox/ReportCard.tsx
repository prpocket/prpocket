import { StyleSheet, Text, View } from "react-native";

import { type Theme, useTheme } from "../theme";
import { Card, Icon, type IconName, text } from "../ui";
import { plainText } from "./logic";
import type { RunReport } from "./types";

const ITEM = { done: "Done", partly: "Partly done", not_done: "Not done" } as const;
const TESTS = { passed: "Tests passed", failed: "Tests failed", not_run: "Tests not run" } as const;

const itemLook = (status: RunReport["items"][number]["status"], theme: Theme): [IconName, string] =>
  status === "done" ? ["check-circle-fill", theme.success] : status === "partly" ? ["circle", theme.warning] : ["x", theme.danger];
const testLook = (result: NonNullable<RunReport["tests"]>["result"], theme: Theme): [IconName, string] =>
  result === "passed" ? ["check-circle-fill", theme.success] : result === "failed" ? ["alert", theme.danger] : ["alert", theme.warning];

/** What Claude says it did. It is Claude's word, so the change itself is always shown too. */
export function ReportCard({ report }: { report: RunReport }) {
  const theme = useTheme();
  return (
    <Card>
      <Text accessibilityRole="header" style={[text.strong, { color: theme.text }]}>
        {"Claude's report"}
      </Text>
      {report.summary !== "" && (
        <Text selectable style={[text.body, { color: theme.text }]}>
          {plainText(report.summary)}
        </Text>
      )}
      {report.items.map((item, i) => {
        const [icon, color] = itemLook(item.status, theme);
        return <Line key={i} icon={icon} color={color} label={ITEM[item.status]} detail={item.text} />;
      })}
      {report.tests && <Line icon={testLook(report.tests.result, theme)[0]} color={testLook(report.tests.result, theme)[1]} label={TESTS[report.tests.result]} detail={report.tests.note} />}
      {report.unsure.length > 0 && (
        <View style={[styles.notice, { backgroundColor: theme.notice }]}>
          <Text style={[text.small, { color: theme.onNotice, fontWeight: "700" }]}>Check this before you push</Text>
          {report.unsure.map((line, i) => (
            <Text key={i} selectable style={[text.small, { color: theme.onNotice }]}>
              {plainText(line)}
            </Text>
          ))}
        </View>
      )}
    </Card>
  );
}

function Line(props: { icon: IconName; color: string; label: string; detail?: string }) {
  const theme = useTheme();
  return (
    <View style={styles.line}>
      <View style={styles.icon}>
        <Icon name={props.icon} size={16} color={props.color} />
      </View>
      <Text selectable style={[text.small, styles.grow, { color: theme.text }]}>
        <Text style={{ fontWeight: "700", color: props.color }}>{props.label}</Text>
        {props.detail ? `  ${plainText(props.detail)}` : ""}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", gap: 10 },
  icon: { paddingTop: 2 },
  grow: { flex: 1 },
  notice: { borderRadius: 12, padding: 12, gap: 4 },
});
