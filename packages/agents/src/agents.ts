// The AI agents a user can choose from. Each runs in the user's own fork, with the user's own key.

export type AgentId = "claude" | "codex" | "gemini";

export interface Agent {
  name: string;
  /** The Actions secrets it can work with. One of them is enough. */
  secrets: readonly string[];
}

export const AGENTS: Record<AgentId, Agent> = {
  claude: { name: "Claude", secrets: ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"] },
  codex: { name: "Codex", secrets: ["OPENAI_API_KEY"] },
  gemini: { name: "Gemini", secrets: ["GEMINI_API_KEY"] },
};

export const AGENT_IDS = Object.keys(AGENTS) as AgentId[];

export const isAgent = (value: unknown): value is AgentId => typeof value === "string" && Object.hasOwn(AGENTS, value);

/** The first workflow version with a choice. Older copies always run Claude. */
export const TAKES_AGENT = 8;

/** An agent's own error doesn't say what to do about it. */
export function explainFailure(agent: AgentId, reason: string): string {
  // Copies of the workflow before version 11 need it.
  if (agent === "claude" && /not installed on this repository/i.test(reason)) {
    return "Claude could not start, because the Claude GitHub App has no access to this fork. Update the workflow on the setup page: the newer one doesn't need that app. Nothing was changed.";
  }
  if (agent === "claude" && /invalid bearer token|failed to authenticate|invalid x-api-key/i.test(reason)) {
    return "Claude didn't accept the token saved on GitHub. Run claude setup-token on your computer, copy the whole token as one line, and save it again as CLAUDE_CODE_OAUTH_TOKEN.";
  }
  if (agent === "gemini" && /api key not valid|api_key_invalid|unauthenticated/i.test(reason)) {
    return "Gemini didn't accept the key saved on GitHub. Copy it again from Google AI Studio and save it as GEMINI_API_KEY.";
  }
  if (agent === "gemini" && /quota|resource_exhausted|rate limit/i.test(reason)) {
    return "Your Gemini key has reached its limit. The free one allows a number of requests each day, and only the Flash models. Try again tomorrow, or choose the Automatic model.";
  }
  // Workflows made before 24 December 2026 pass on only the first characters of an answer from Google, which is JSON.
  if (agent === "gemini" && /^Gemini said:\s*\{?\\?$/.test(reason)) {
    return "Google refused the request, and the reason got lost on the way. Most often the key saved as GEMINI_API_KEY is wrong. The log on GitHub says which.";
  }
  if (agent === "gemini" && /^Gemini said: Operation cancelled\.?$/.test(reason)) {
    return "Gemini didn't finish within 25 minutes, so it was stopped and nothing was changed. Ask for a smaller part of the task, or try again.";
  }
  if (agent === "gemini" && /is not found for API version|requested entity was not found|model not found/i.test(reason)) {
    return "Google doesn't offer this model to your key. Choose the Automatic model and try again.";
  }
  if (agent === "codex" && /^Codex stopped with an error/.test(reason)) {
    return "Codex stopped with an error. Most often the key saved as OPENAI_API_KEY is wrong, or its OpenAI account has no credit left. The log on GitHub says which.";
  }
  return reason;
}
