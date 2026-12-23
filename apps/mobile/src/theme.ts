import { Platform, useColorScheme } from "react-native";

import type { Badge } from "./inbox/types";

const light = {
  background: "#f2f3f9",
  card: "#ffffff",
  raised: "#e8eaf2",
  /** The chosen part of a switch. */
  thumb: "#ffffff",
  border: "#e1e4ee",
  text: "#171a21",
  muted: "#535b69",
  accent: "#4b48c8",
  accentSoft: "#e9e8fb",
  /** Under white text, in both schemes. */
  accentStrong: "#4b48c8",
  onAccent: "#ffffff",
  // Claude's own colour: only for what Claude does or did, never for what the user decides.
  claude: "#ad4a28",
  /** Its usual orange. Too faint for words, so for icons only. */
  claudeMark: "#d97757",
  /** Under white text, in both schemes. */
  claudeStrong: "#b9522f",
  claudeSoft: "#fbe7de",
  /** Takes the place of the glow while Claude works, with light along the edges. */
  claudeGlow: "radial-gradient(circle at 12% -4%, rgba(217,119,87,0.3), rgba(217,119,87,0) 48%), radial-gradient(circle at 100% 12%, rgba(240,170,90,0.2), rgba(240,170,90,0) 42%), radial-gradient(circle at 60% 104%, rgba(217,95,70,0.18), rgba(217,95,70,0) 46%)",
  claudeEdge: "inset 0 0 44px rgba(217,119,87,0.6), inset 0 0 12px rgba(217,119,87,0.45)",
  // See glass.tsx. The glow is the colour behind the page, which the glass picks up.
  glass: "rgba(255,255,255,0.62)",
  glassSolid: "rgba(252,252,255,0.96)",
  /** In Apple's glass, so words on it stay readable over words behind it. */
  glassTint: "rgba(255,255,255,0.7)",
  glassEdge: "rgba(255,255,255,0.9)",
  glassShadow: "0 10px 30px rgba(28,26,90,0.18), 0 1px 4px rgba(28,26,90,0.10), inset 0 1px 0 rgba(255,255,255,0.9)",
  glow: "radial-gradient(circle at 12% -4%, rgba(118,108,255,0.24), rgba(118,108,255,0) 46%), radial-gradient(circle at 100% 12%, rgba(64,190,255,0.18), rgba(64,190,255,0) 42%), radial-gradient(circle at 60% 104%, rgba(255,140,200,0.14), rgba(255,140,200,0) 44%)",
  success: "#0f6b2f",
  danger: "#a8162b",
  warning: "#6b5000",
  notice: "#fff1c2",
  onNotice: "#4d3800",
  diff: { add: "#e2f6e7", addText: "#0b4d22", del: "#fde8e8", delText: "#7c1020", hunk: "#eceef8", hunkText: "#4a4f63" },
  badge: {
    needs_reply: { background: "#dfecff", text: "#0a4594" },
    ci_failing: { background: "#ffe3e2", text: "#8e0c22" },
    conflict: { background: "#ffe9a8", text: "#5a4300" },
    bot_review: { background: "#efe6ff", text: "#4c2889" },
    approved: { background: "#d9f5df", text: "#0b5a24" },
    ci_waiting: { background: "#fff1c2", text: "#624a00" },
    stale: { background: "#e6e9ee", text: "#424a57" },
    review_requested: { background: "#dfecff", text: "#0a4594" },
    new_commits: { background: "#efe6ff", text: "#4c2889" },
  } satisfies Record<Badge, { background: string; text: string }>,
};

const dark: typeof light = {
  background: "#090a10",
  card: "#161923",
  raised: "#222633",
  thumb: "#3a3f52",
  border: "#282d3b",
  text: "#eceff5",
  muted: "#9aa3b2",
  accent: "#a5a3ff",
  accentSoft: "#25244a",
  accentStrong: "#5b57e0",
  onAccent: "#12112e",
  // Claude's own colour: only for what Claude does or did, never for what the user decides.
  claude: "#ee9a7b",
  /** Its usual orange. Too faint for words, so for icons only. */
  claudeMark: "#d97757",
  /** Under white text, in both schemes. */
  claudeStrong: "#b9522f",
  claudeSoft: "#42241a",
  /** Takes the place of the glow while Claude works, with light along the edges. */
  claudeGlow: "radial-gradient(circle at 12% -4%, rgba(217,119,87,0.36), rgba(217,119,87,0) 48%), radial-gradient(circle at 100% 12%, rgba(240,170,90,0.18), rgba(240,170,90,0) 42%), radial-gradient(circle at 60% 104%, rgba(217,95,70,0.24), rgba(217,95,70,0) 46%)",
  claudeEdge: "inset 0 0 54px rgba(217,119,87,0.6), inset 0 0 12px rgba(238,154,123,0.5)",
  glass: "rgba(38,40,58,0.55)",
  glassSolid: "rgba(33,36,50,0.97)",
  glassTint: "rgba(22,24,36,0.7)",
  glassEdge: "rgba(255,255,255,0.16)",
  glassShadow: "0 12px 34px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.14)",
  glow: "radial-gradient(circle at 12% -4%, rgba(104,92,255,0.34), rgba(104,92,255,0) 46%), radial-gradient(circle at 100% 12%, rgba(30,140,220,0.22), rgba(30,140,220,0) 42%), radial-gradient(circle at 60% 104%, rgba(190,70,170,0.18), rgba(190,70,170,0) 44%)",
  success: "#7fdc95",
  danger: "#ff9c98",
  warning: "#f2d06b",
  notice: "#3d2f00",
  onNotice: "#ffe58a",
  diff: { add: "#10301b", addText: "#b6f0c4", del: "#3b161b", delText: "#ffc9c7", hunk: "#1c2030", hunkText: "#a5adc4" },
  badge: {
    needs_reply: { background: "#12305a", text: "#afd3ff" },
    ci_failing: { background: "#4a151b", text: "#ffc1bc" },
    conflict: { background: "#443500", text: "#ffdc70" },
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
