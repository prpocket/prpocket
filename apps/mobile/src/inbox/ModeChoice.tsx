import { useState } from "react";
import { Text } from "react-native";

import { Segmented } from "../Segmented";
import { useTheme } from "../theme";
import { text } from "../ui";
import { wantsAnswer } from "./logic";
import type { RunMode } from "./types";

/** Follows the words until the user picks one: a question starts as "Just ask". */
export function useMode(words: string, start: RunMode = "change"): { mode: RunMode; guessed: boolean; setMode: (mode: RunMode) => void } {
  const [picked, setMode] = useState<RunMode | null>(null);
  const guessed = picked === null && start === "change" && wantsAnswer(words);
  return { mode: picked ?? (guessed ? "ask" : start), guessed, setMode };
}

/** Whether Claude may edit, or only reads and answers. */
export function ModeChoice({ mode, guessed = false, onMode }: { mode: RunMode; guessed?: boolean; onMode: (mode: RunMode) => void }) {
  const theme = useTheme();
  return (
    <>
      <Segmented
        role="radio"
        options={[
          { key: "change", label: "Change code", icon: "pencil" },
          { key: "ask", label: "Just ask", icon: "comment-discussion" },
        ]}
        value={mode}
        onChange={onMode}
      />
      {guessed && (
        <Text accessibilityLiveRegion="polite" style={[text.small, { color: theme.claude }]}>
          This reads like a question, so Claude only answers. Tap Change code if you want a change.
        </Text>
      )}
    </>
  );
}
