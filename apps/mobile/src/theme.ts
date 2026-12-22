import { useColorScheme } from "react-native";

import type { Badge } from "./inbox/types";

const light = {
  background: "#f6f8fa",
  card: "#ffffff",
  border: "#d0d7de",
  text: "#1f2328",
  muted: "#59636e",
  accent: "#0757ba",
  onAccent: "#ffffff",
  danger: "#a40e26",
  notice: "#fff1c2",
  onNotice: "#4d3800",
  badge: {
    needs_reply: { background: "#ddf0ff", text: "#054a99" },
    ci_failing: { background: "#ffe2e0", text: "#8e0c22" },
    conflict: { background: "#ffe8d1", text: "#7d3800" },
    bot_review: { background: "#eee3ff", text: "#4c2889" },
    approved: { background: "#d7f5dd", text: "#0b5a24" },
    ci_waiting: { background: "#fff1c2", text: "#624a00" },
    stale: { background: "#e6e9ed", text: "#424a53" },
  } satisfies Record<Badge, { background: string; text: string }>,
};

const dark: typeof light = {
  background: "#0d1117",
  card: "#161b22",
  border: "#30363d",
  text: "#e6edf3",
  muted: "#9da7b3",
  accent: "#6cb0ff",
  onAccent: "#0d1117",
  danger: "#ff9a94",
  notice: "#3d2f00",
  onNotice: "#ffe58a",
  badge: {
    needs_reply: { background: "#0c2d52", text: "#a5d1ff" },
    ci_failing: { background: "#4d1218", text: "#ffc1bc" },
    conflict: { background: "#4a2503", text: "#ffc995" },
    bot_review: { background: "#2f1d52", text: "#d9c4ff" },
    approved: { background: "#0d3b1c", text: "#9be9a8" },
    ci_waiting: { background: "#3d2f00", text: "#ffe58a" },
    stale: { background: "#272d36", text: "#c2cad3" },
  },
};

export type Theme = typeof light;
export const useTheme = (): Theme => (useColorScheme() === "dark" ? dark : light);
