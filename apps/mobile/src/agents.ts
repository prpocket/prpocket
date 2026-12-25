// The AIs a user can choose from, as the app shows them. Must name the same ones as packages/agents/src/agents.ts.
import type { SetupReport } from "./inbox/types.ts";

export type AgentId = "claude" | "codex" | "gemini";

export interface Agent {
  id: AgentId;
  name: string;
  /** Who runs its models. */
  maker: string;
  /** What running it uses up, after "your". */
  limits: string;
  /** What a user needs, for choosing. */
  needs: string;
  /** In two or three words. */
  price: string;
  /** The Actions secret its key is saved as. */
  secret: string;
}

export const AGENTS: Record<AgentId, Agent> = {
  claude: {
    id: "claude", name: "Claude", maker: "Anthropic", limits: "Claude limits", price: "Your Claude plan", secret: "CLAUDE_CODE_OAUTH_TOKEN",
    needs: "Works with a Claude Pro or Max plan, or with a key from Anthropic. It can also resolve merge conflicts.",
  },
  codex: {
    id: "codex", name: "Codex", maker: "OpenAI", limits: "OpenAI credit", price: "Pay by use", secret: "OPENAI_API_KEY",
    needs: "Works with a key from OpenAI, which you pay by use. A ChatGPT plan can't be used here.",
  },
  gemini: {
    id: "gemini", name: "Gemini", maker: "Google", limits: "Gemini limits", price: "Free to start", secret: "GEMINI_API_KEY",
    needs: "Works with a key from Google AI Studio. The free one has a daily limit and uses Google's faster models.",
  },
};

export const AGENT_LIST: readonly Agent[] = Object.values(AGENTS);

/** What the phone remembered, or null when nothing was chosen yet. */
export const readAgent = (stored: string | null): AgentId | null => AGENT_LIST.find((a) => a.id === stored)?.id ?? null;

/** Who did a run. An older backend, and every run by Claude, doesn't say. */
export const agentOf = (run: { agent?: AgentId } | null | undefined): Agent => AGENTS[run?.agent ?? "claude"] ?? AGENTS.claude;

/** The first workflow version that can run anything but Claude. */
const TAKES_AGENT = 8;

/** Who to offer first for another try: an AI that is ready there and didn't do the first one. While that isn't known, the user's own. */
export function rivalOf(first: AgentId, chosen: AgentId, setup: SetupReport | undefined): AgentId {
  if (!setup) return chosen;
  const ready = [chosen, ...AGENT_LIST.map((a) => a.id)].filter((id) => setupFor(setup, id).ready);
  return ready.find((id) => id !== first) ?? ready[0] ?? chosen;
}

/** Those that could start in a repository right now. */
export const readyAgents = (setup: SetupReport | undefined): Agent[] => (setup ? AGENT_LIST.filter((a) => setupFor(setup, a.id).ready) : []);

/** The report of a repository as it is for this agent. The server's own verdict is about Claude. */
export function setupFor(setup: SetupReport, agent: AgentId): SetupReport {
  if (agent === "claude") return setup;
  const { secret, name } = AGENTS[agent];
  const place = setup.checks.filter((c) => c.id !== "secret");
  const knows = (setup.version ?? 0) >= TAKES_AGENT;
  const key = setup.agents?.includes(agent) ?? false;
  return {
    ...setup,
    ready: knows && key && place.every((c) => c.status !== "missing"),
    outdated: setup.outdated === true || !knows,
    checks: [...place, { id: "secret", status: key ? "ok" : setup.agents ? "missing" : "unknown", message: key ? `A key for ${name} is saved.` : `Save ${secret} as an Actions secret on your fork.` }],
  };
}
