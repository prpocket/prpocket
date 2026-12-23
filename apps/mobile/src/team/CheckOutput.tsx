import { useState } from "react";
import { StyleSheet, Text } from "react-native";

import { MONO, useTheme } from "../theme";
import { TextButton } from "../ui";
import { showHidden } from "../inbox/visible";

const PREVIEW_LINES = 8;

/** The last lines the project's check printed. The end says most, so that is what shows first. */
export function CheckOutput({ value }: { value: string }) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const lines = showHidden(value).split("\n");
  const long = lines.length > PREVIEW_LINES;
  return (
    <>
      <Text selectable accessibilityLabel={`What the check printed: ${value}`} style={[styles.output, { color: theme.text, backgroundColor: theme.raised }]}>
        {(open ? lines : lines.slice(-PREVIEW_LINES)).join("\n")}
      </Text>
      {long && <TextButton label={open ? "Show less" : "Show everything it printed"} onPress={() => setOpen(!open)} />}
    </>
  );
}

const styles = StyleSheet.create({
  output: { fontFamily: MONO, fontSize: 12, lineHeight: 17, borderRadius: 18, padding: 12, overflow: "hidden" },
});
