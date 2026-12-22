import { Platform, useColorScheme } from "react-native";

import type { Badge } from "./inbox/types";

const light = {
  background: "#f4f5f8",
  card: "#ffffff",
  raised: "#eceef3",
  border: "#e0e3ea",
  text: "#171a21",
  muted: "#5c6472",
  accent: "#4b48c8",
  accentSoft: "#e9e8fb",
  onAccent: "#ffffff",
  success: "#0f6b2f",
  danger: "#a8162b",
  warning: "#7d4a00",
  notice: "#fff1c2",
  onNotice: "#4d3800",
  diff: { add: "#e2f6e7", addText: "#0b4d22", del: "#fde8e8", delText: "#7c1020", hunk: "#eceef8", hunkText: "#4a4f63" },
  badge: {
    needs_reply: { background: "#dfecff", text: "#0a4594" },
    ci_failing: { background: "#ffe3e2", text: "#8e0c22" },
    conflict: { background: "#ffe9d3", text: "#7a3700" },
    bot_review: { background: "#efe6ff", text: "#4c2889" },
    approved: { background: "#d9f5df", text: "#0b5a24" },
    ci_waiting: { background: "#fff1c2", text: "#624a00" },
    stale: { background: "#e6e9ee", text: "#424a57" },
    review_requested: { background: "#dfecff", text: "#0a4594" },
    new_commits: { background: "#efe6ff", text: "#4c2889" },
  } satisfies Record<Badge, { background: string; text: string }>,
};

const dark: typeof light = {
  background: "#0b0d12",
  card: "#151820",
  raised: "#1f232d",
  border: "#262b36",
  text: "#eceff5",
  muted: "#9aa3b2",
  accent: "#a5a3ff",
  accentSoft: "#25244a",
  onAccent: "#12112e",
  success: "#7fdc95",
  danger: "#ff9c98",
  warning: "#ffc37a",
  notice: "#3d2f00",
  onNotice: "#ffe58a",
  diff: { add: "#10301b", addText: "#b6f0c4", del: "#3b161b", delText: "#ffc9c7", hunk: "#1c2030", hunkText: "#a5adc4" },
  badge: {
    needs_reply: { background: "#12305a", text: "#afd3ff" },
    ci_failing: { background: "#4a151b", text: "#ffc1bc" },
    conflict: { background: "#472706", text: "#ffcb99" },
    bot_review: { background: "#31205a", text: "#dac7ff" },
    approved: { background: "#103a1f", text: "#a0ebad" },
    ci_waiting: { background: "#3d2f00", text: "#ffe58a" },
    stale: { background: "#272c36", text: "#c3cad6" },
    review_requested: { background: "#12305a", text: "#afd3ff" },
    new_commits: { background: "#31205a", text: "#dac7ff" },
  },
};

export type Theme = typeof light;
export const useTheme = (): Theme => (useColorScheme() === "dark" ? dark : light);
export const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "Consolas, monospace" });
