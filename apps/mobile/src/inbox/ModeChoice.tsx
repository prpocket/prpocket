import { Segmented } from "../Segmented";
import type { RunMode } from "./types";

/** Whether Claude may edit, or only reads and answers. */
export const ModeChoice = ({ mode, onMode }: { mode: RunMode; onMode: (mode: RunMode) => void }) => (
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
