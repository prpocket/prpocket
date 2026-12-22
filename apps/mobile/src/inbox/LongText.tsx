import { useState } from "react";
import { Text } from "react-native";

import { useTheme } from "../theme";
import { text, TextButton } from "../ui";

const PREVIEW_LINES = 7;

export function LongText({ value, selectable = true }: { value: string; selectable?: boolean }) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const long = value.length > 280 || value.split("\n").length > PREVIEW_LINES;
  return (
    <>
      <Text selectable={selectable} style={[text.body, { color: theme.text }]} numberOfLines={expanded ? undefined : PREVIEW_LINES}>
        {value}
      </Text>
      {long && <TextButton label={expanded ? "Show less" : "Show more"} onPress={() => setExpanded(!expanded)} />}
    </>
  );
}
