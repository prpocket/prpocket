import { useState } from "react";

import { Segmented } from "../Segmented";
import { wantsAnswer } from "./logic";
import type { RunMode } from "./types";

/** Follows the words until the user picks one: a question starts as "Just ask". Picking null follows them again. */
export function useMode(words: string, start: RunMode = "change"): { mode: RunMode; setMode: (mode: RunMode | null) => void } {
  const [picked, setMode] = useState<RunMode | null>(null);
  const guessed = picked === null && start === "change" && wantsAnswer(words);
  return { mode: picked ?? (guessed ? "ask" : start), setMode };
}

/** Whether Claude may edit, or only reads and answers. */
export function ModeChoice({ mode, onMode }: { mode: RunMode; onMode: (mode: RunMode) => void }) {
  return (
    <Segmented
      role="radio"
      options={[
        { key: "change", label: "Change code", icon: "pencil" },
        { key: "ask", label: "Just ask", icon: "comment-discussion" },
      ]}
      value={mode}
      onChange={onMode}
    />
  );
}
