import { Platform, useColorScheme } from "react-native";

import { useAgent } from "./agent";
import type { AgentId } from "./agents";
import type { Glow } from "./glow";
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
  // See glass.tsx. The glow is the colour behind the page, which the glass picks up.
  glass: "rgba(255,255,255,0.62)",
  glassSolid: "rgba(252,252,255,0.96)",
  /** In Apple's glass, so words on it stay readable over words behind it. */
  glassTint: "rgba(255,255,255,0.7)",
  glassEdge: "rgba(255,255,255,0.9)",
  glassShadow: "0 10px 30px rgba(28,26,90,0.18), 0 1px 4px rgba(28,26,90,0.10), inset 0 1px 0 rgba(255,255,255,0.9)",
  glow: [[118, 108, 255, 0.24], [64, 190, 255, 0.18], [255, 140, 200, 0.14]] as Glow,
  /** Days of a contribution graph, from none to many. One hue in even steps, each clear of the card. */
  graph: ["#e8eaf2", "#b1adf5", "#8b86ea", "#6560d8", "#3b38ab"],
  success: "#0f6b2f",
  danger: "#a8162b",
  warning: "#6b5000",
  notice: "#fff1c2",
  onNotice: "#4d3800",
  diff: { add: "#e2f6e7", addText: "#0b4d22", del: "#fde8e8", delText: "#7c1020", hunk: "#eceef8", hunkText: "#4a4f63" },
  /** An open pull request with nothing in its way yet. */
  open: { background: "#e4f3e9", text: "#0f6b2f" },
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
  glass: "rgba(38,40,58,0.55)",
  glassSolid: "rgba(33,36,50,0.97)",
  glassTint: "rgba(22,24,36,0.7)",
  glassEdge: "rgba(255,255,255,0.16)",
  glassShadow: "0 12px 34px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.14)",
  glow: [[104, 92, 255, 0.34], [30, 140, 220, 0.22], [190, 70, 170, 0.18]] as Glow,
  graph: ["#222633", "#46439a", "#6663d0", "#8f8cf3", "#c6c4ff"],
  success: "#7fdc95",
  danger: "#ff9c98",
  warning: "#f2d06b",
  notice: "#3d2f00",
  onNotice: "#ffe58a",
  diff: { add: "#10301b", addText: "#b6f0c4", del: "#3b161b", delText: "#ffc9c7", hunk: "#1c2030", hunkText: "#a5adc4" },
  open: { background: "#182a24", text: "#7fdc95" },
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

/** An agent's own colour: only for what it does or did, never for what the user decides. */
interface AgentColours {
  agent: string;
  /** For icons and large shapes. */
  agentMark: string;
  /** Under white text. */
  agentStrong: string;
  agentSoft: string;
  /** Takes the place of the glow while the agent works, with light along the edges. */
  agentGlow: Glow;
  agentEdge: string;
}

const edge = (rgb: string, strong: number): string => `inset 0 0 72px rgba(${rgb},${strong}), inset 0 0 20px rgba(${rgb},${(strong * 0.6).toFixed(2)})`;

const AGENT_COLOURS: Record<AgentId, { light: AgentColours; dark: AgentColours }> = {
  claude: {
    light: {
      agent: "#ad4a28", agentMark: "#d97757", agentStrong: "#b9522f", agentSoft: "#fbe7de",
      agentGlow: [[217, 119, 87, 0.28], [240, 170, 90, 0.19], [217, 95, 70, 0.17]], agentEdge: edge("217,119,87", 0.42),
    },
    dark: {
      agent: "#ee9a7b", agentMark: "#d97757", agentStrong: "#b9522f", agentSoft: "#42241a",
      agentGlow: [[217, 119, 87, 0.34], [240, 170, 90, 0.17], [217, 95, 70, 0.22]], agentEdge: edge("222,128,98", 0.42),
    },
  },
  codex: {
    light: {
      agent: "#0b6b5c", agentMark: "#1a9d88", agentStrong: "#0d7665", agentSoft: "#daf2ec",
      agentGlow: [[26, 157, 136, 0.26], [90, 200, 160, 0.18], [30, 140, 150, 0.16]], agentEdge: edge("26,157,136", 0.4),
    },
    dark: {
      agent: "#63d4bf", agentMark: "#2fb8a1", agentStrong: "#0d7665", agentSoft: "#10372f",
      agentGlow: [[26, 157, 136, 0.32], [90, 200, 160, 0.16], [30, 140, 150, 0.22]], agentEdge: edge("47,184,161", 0.38),
    },
  },
  gemini: {
    light: {
      agent: "#1c5bbf", agentMark: "#3f84ee", agentStrong: "#2563c4", agentSoft: "#e0ebfd",
      agentGlow: [[63, 132, 238, 0.28], [80, 190, 240, 0.2], [70, 110, 230, 0.16]], agentEdge: edge("63,132,238", 0.4),
    },
    dark: {
      agent: "#8db8fa", agentMark: "#5a99f5", agentStrong: "#2563c4", agentSoft: "#182c50",
      agentGlow: [[63, 132, 238, 0.34], [80, 190, 240, 0.18], [70, 110, 230, 0.24]], agentEdge: edge("90,153,245", 0.4),
    },
  },
};

export type Theme = typeof light & AgentColours;

// Made once, so that a theme stays the same object.
const themesOf = (agent: AgentId): { light: Theme; dark: Theme } => ({ light: { ...light, ...AGENT_COLOURS[agent].light }, dark: { ...dark, ...AGENT_COLOURS[agent].dark } });
const THEMES: Record<AgentId, { light: Theme; dark: Theme }> = { claude: themesOf("claude"), codex: themesOf("codex"), gemini: themesOf("gemini") };

/** The colours for this phone, with those of the agent that this part of the screen is about. */
export function useTheme(): Theme {
  const { id } = useAgent();
  return THEMES[id][useColorScheme() === "dark" ? "dark" : "light"];
}
/** How one agent looks, for choosing between them. */
export const useThemeOf = (id: AgentId): Theme => THEMES[id][useColorScheme() === "dark" ? "dark" : "light"];
export const MONO = Platform.select({ ios: "Menlo", android: "monospace", default: "Consolas, monospace" });
