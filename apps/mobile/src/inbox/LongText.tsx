import { useState } from "react";
import { Text } from "react-native";

import { useTheme } from "../theme";
import { text, TextButton } from "../ui";

/** `lines`: how many show until the user wants more. */
export function LongText({ value, selectable = true, lines = 7 }: { value: string; selectable?: boolean; lines?: number }) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const long = value.length > lines * 40 || value.split("\n").length > lines;
  return (
    <>
      <Text selectable={selectable} style={[text.body, { color: theme.text }]} numberOfLines={expanded || !long ? undefined : lines}>
        {value}
      </Text>
      {long && <TextButton label={expanded ? "Show less" : "Show more"} onPress={() => setExpanded(!expanded)} />}
    </>
  );
}
